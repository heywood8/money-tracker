import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import { UPDATE_ERROR, createUpdateError as updateError } from '../utils/updateErrors';
import { settleWithin } from '../utils/settleWithin';
import { canInstallSilently, getSupportedAbis, installSilently, isInstallBusy } from './silentInstaller';

const APP_VERSION = require('../../package.json').version;

const DEFAULT_GITHUB_OWNER = 'heywood8';
const DEFAULT_GITHUB_REPO = 'money-tracker';

const GITHUB_API_VERSION = '2022-11-28';
const UPDATE_CHECK_TIMEOUT_MS = 8000;

// Only allow safe characters in filenames downloaded to the cache directory.
// Prevents path traversal attacks (e.g. "../../../data/data/com.pkg/databases/penny.db").
export const sanitizeFilename = (raw) => {
  if (!raw || typeof raw !== 'string') return 'penny-update.apk';
  const safe = raw.replace(/[^a-zA-Z0-9._-]/g, '_');
  return safe.toLowerCase().endsWith('.apk') && safe.length > 4 ? safe : 'penny-update.apk';
};

const normalizeVersion = (value) => {
  if (!value || typeof value !== 'string') {
    return null;
  }

  // Handles values like "v1.2.3", "penny-v1.2.3", or "release-1.2.3-beta.1"
  const match = value.match(/(\d+)\.(\d+)\.(\d+)/);
  if (!match) {
    return null;
  }

  return `${Number(match[1])}.${Number(match[2])}.${Number(match[3])}`;
};

export const parseVersionFromRelease = (release) => {
  if (!release) {
    return null;
  }
  return normalizeVersion(release.tag_name) || normalizeVersion(release.name);
};

export const compareVersions = (left, right) => {
  const parsedLeft = normalizeVersion(left);
  const parsedRight = normalizeVersion(right);

  if (!parsedLeft || !parsedRight) {
    return 0;
  }

  const leftParts = parsedLeft.split('.').map(Number);
  const rightParts = parsedRight.split('.').map(Number);

  for (let i = 0; i < 3; i += 1) {
    if (leftParts[i] > rightParts[i]) return 1;
    if (leftParts[i] < rightParts[i]) return -1;
  }

  return 0;
};

// What a device is assumed to run when this build of Penny cannot say (see getSupportedAbis).
const DEFAULT_ABIS = ['arm64-v8a', 'armeabi-v7a'];

// The ABI a release APK's name stands for, or null for one that names none. Matches the
// "_arm64" / "_x86_64" suffixes the release workflow writes, and the usual spellings of the rest.
export const apkAbiOf = (name) => {
  if (typeof name !== 'string') return null;
  if (/x86[_-]?64/i.test(name)) return 'x86_64';
  if (/x86/i.test(name)) return 'x86';
  if (/arm64|aarch64/i.test(name)) return 'arm64-v8a';
  if (/armeabi|armv7|arm32/i.test(name)) return 'armeabi-v7a';
  return null;
};

// Whether an APK of this name can run here: it names no ABI, or one the device has.
const isApkForDevice = (fileName) => {
  const abi = apkAbiOf(fileName);
  return !abi || (getSupportedAbis() || DEFAULT_ABIS).includes(abi);
};

// Picks the release APK this device can run: its own ABIs in order of preference (Build.SUPPORTED_ABIS,
// arm64-v8a before armeabi-v7a), then an APK naming no ABI. Null when the release has none of
// those, which callers treat as "no APK for this device".
export const extractApkAsset = (assets = [], { abis = getSupportedAbis() } = {}) => {
  if (!Array.isArray(assets)) {
    return null;
  }

  const apkAssets = assets.filter((asset) => {
    if (!asset || typeof asset.name !== 'string') {
      return false;
    }
    return asset.name.toLowerCase().endsWith('.apk') && !!asset.browser_download_url;
  });

  // A release carries one APK per ABI ("<tag>_arm64.apk" and "<tag>_x86_64.apk"; older releases
  // have an unsuffixed arm64 one). The two are built in parallel and attached as each finishes, so
  // for a while a release may hold only the x86_64 one. Handing that to an ARM phone is what
  // produced INSTALL_FAILED_NO_MATCHING_ABIS in the field, so an APK for another CPU is never a
  // fallback: with no match the release counts as having no APK yet, which is also the truth.
  // Asset order in the GitHub API is not guaranteed either, so the first .apk is not taken.
  const deviceAbis = abis && abis.length > 0 ? abis : DEFAULT_ABIS;
  for (const abi of deviceAbis) {
    const match = apkAssets.find((asset) => apkAbiOf(asset.name) === abi);
    if (match) return match;
  }
  // An APK that names no ABI is the older arm64 build or a multi-ABI one.
  return apkAssets.find((asset) => apkAbiOf(asset.name) === null) || null;
};

// Finds the checksum asset matching the APK filename.
//
// The release pipeline uploads "<apkName>.md5" produced by md5sum, beside the "<apkName>.sha256"
// it has always published for people verifying a download by hand. The app reads the .md5 one
// because that is the only digest the platform will compute for us natively — see computeFileMd5
// for why a cheaper digest loses nothing here. A release published before the pipeline started
// attaching .md5 has no usable checksum, and falls back to the structural check.
export const extractChecksumAsset = (assets = [], apkFilename) => {
  if (!Array.isArray(assets) || !apkFilename) {
    return null;
  }
  const expected = `${apkFilename}.md5`;
  return assets.find((asset) => {
    if (!asset || typeof asset.name !== 'string') return false;
    return asset.name === expected && !!asset.browser_download_url;
  }) || null;
};

const fetchWithTimeout = async (url, options = {}, timeoutMs = UPDATE_CHECK_TIMEOUT_MS, fetchImpl = fetch) => {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    return await fetchImpl(url, {
      ...options,
      ...(controller ? { signal: controller.signal } : {}),
    });
  } finally {
    if (timeoutId) {
      clearTimeout(timeoutId);
    }
  }
};

const MAX_RELEASES_TO_CHECK = 20;
const MAX_CHANGELOG_ENTRIES = 10;

// GitHub answers every listing endpoint with an ETag. Replaying it as `If-None-Match` turns an
// unchanged listing into a bodiless 304 that does NOT count against the unauthenticated rate
// limit (60 requests/hour/IP), so repeated polling stays cheap in both quota and radio time.
// Keyed by endpoint URL; holds the parsed payload so a 304 can be answered from cache.
const etagCache = new Map();

// Drop every cached ETag/payload. Exported for tests and for callers that need a guaranteed
// fresh read; a stale entry is otherwise harmless because 304 only ever means "unchanged".
export const resetEtagCache = () => {
  etagCache.clear();
};

// `headers` is absent on hand-rolled fetch stubs, so read it defensively.
const readHeader = (response, name) => {
  const getter = response && response.headers && response.headers.get;
  return typeof getter === 'function' ? response.headers.get(name) : null;
};

// Conditional GET returning `{ ok, status, payload }`. A 304 backed by a cache entry is
// reported as ok with the previously parsed payload — "not modified" is a success, not an
// error. Callers keep their own handling of a genuine failure via `status`.
const fetchJsonWithEtag = async (endpoint, headers, fetchImpl) => {
  const cached = etagCache.get(endpoint);

  const response = await fetchWithTimeout(
    endpoint,
    {
      headers: {
        ...headers,
        ...(cached ? { 'If-None-Match': cached.etag } : {}),
      },
    },
    UPDATE_CHECK_TIMEOUT_MS,
    fetchImpl,
  );

  if (response.status === 304 && cached) {
    return { ok: true, status: 304, payload: cached.payload };
  }

  if (!response.ok) {
    return { ok: false, status: response.status, payload: null };
  }

  const payload = await response.json();
  const etag = readHeader(response, 'etag');
  if (etag) {
    etagCache.set(endpoint, { etag, payload });
  }
  return { ok: true, status: response.status, payload };
};

// The workflow that builds and attaches the release APK. When a release tag exists but no APK
// is attached yet, this build is usually still running on CI.
const BUILD_WORKFLOW_FILE = 'build-release-apk.yml';
// A full APK build takes ~17 minutes on the GitHub Actions runner; we treat that as 100%.
const BUILD_DURATION_MINUTES = 17;

// Tag pushes (penny-v*) drive the build workflow, so a run's head_branch is the tag that
// triggered it. We use that — falling back to the run's display title — to tie a build run to
// the release version whose APK it is producing.
const versionFromRun = (run) =>
  normalizeVersion(run?.head_branch) || normalizeVersion(run?.display_title) || null;

// Derives a rough completion percentage for a single active workflow run from how long it has
// been running. Returns null when the run has no usable start time.
const computeRunProgress = (run, now, expectedDurationMinutes) => {
  if (!run) {
    return null;
  }

  const startMs = new Date(run.run_started_at || run.created_at || 0).getTime();
  if (!Number.isFinite(startMs) || startMs <= 0) {
    return null;
  }

  const elapsedMinutes = (now - startMs) / 60000;
  if (elapsedMinutes < 0) {
    return null;
  }

  // Cap below 100%: the build is by definition not finished (no APK yet), so never show 100%.
  const rawPercent = Math.round((elapsedMinutes / expectedDurationMinutes) * 100);
  const percent = Math.min(99, Math.max(0, rawPercent));

  return {
    percent,
    elapsedMinutes: Math.floor(elapsedMinutes),
    status: run.status,
    startedAt: run.run_started_at || run.created_at || null,
    htmlUrl: run.html_url || null,
    version: versionFromRun(run),
  };
};

// A run is "active" until GitHub marks it completed (queued / in_progress / waiting / etc.).
const isActiveRun = (run) => !!run && !!run.status && run.status !== 'completed';

// A completed run that did not succeed will never attach an APK — the release stays empty until
// someone re-runs the build. We test for "not success" rather than for a list of failure
// conclusions so that cancelled, timed-out and startup-failure runs all count without having to
// track GitHub's conclusion vocabulary.
const isFailedRun = (run) => !!run && run.status === 'completed' && run.conclusion !== 'success';

const runStartedMs = (run) => new Date(run?.run_started_at || run?.created_at || 0).getTime();

// The user-facing facts about a build that finished without producing an APK.
const describeFailedRun = (run) => ({
  conclusion: run.conclusion || 'failure',
  completedAt: run.updated_at || null,
  htmlUrl: run.html_url || null,
  version: versionFromRun(run),
});

// Fetches the APK build workflow's recent runs, newest-first. Build status is supplementary
// information, so every failure mode — unreachable API, rate limit, unexpected payload — comes
// back as an empty list rather than as an error: not knowing how a build is doing must never
// turn a working update check into a failed one.
const fetchBuildWorkflowRuns = async ({
  owner = DEFAULT_GITHUB_OWNER,
  repo = DEFAULT_GITHUB_REPO,
  fetchImpl = fetch,
} = {}) => {
  const endpoint = `https://api.github.com/repos/${owner}/${repo}/actions/workflows/${BUILD_WORKFLOW_FILE}/runs?per_page=20`;

  try {
    const { ok, payload } = await fetchJsonWithEtag(
      endpoint,
      {
        Accept: 'application/vnd.github+json',
        'User-Agent': `Penny/${APP_VERSION}`,
        'X-GitHub-Api-Version': GITHUB_API_VERSION,
      },
      fetchImpl,
    );

    if (!ok) {
      return [];
    }

    const runs = Array.isArray(payload?.workflow_runs) ? payload.workflow_runs : [];
    return runs.filter(Boolean).sort((a, b) => runStartedMs(b) - runStartedMs(a));
  } catch {
    return [];
  }
};

// All currently active runs of the APK build workflow, each mapped to a rough completion
// percentage. Returned newest-first so the most recently started run is first. Returns an empty
// array when the API is unreachable, when there are no active runs, or when timing data is
// unusable.
export const fetchActiveBuildRuns = async ({
  owner = DEFAULT_GITHUB_OWNER,
  repo = DEFAULT_GITHUB_REPO,
  fetchImpl = fetch,
  now = Date.now(),
  expectedDurationMinutes = BUILD_DURATION_MINUTES,
} = {}) => {
  const runs = await fetchBuildWorkflowRuns({ owner, repo, fetchImpl });
  return runs
    .filter(isActiveRun)
    .map((run) => computeRunProgress(run, now, expectedDurationMinutes))
    .filter(Boolean);
};

// Reduces the build workflow's runs to one state per release version, so a release still missing
// its APK can say *why*. The newest run for a version wins — a re-run supersedes the attempt
// before it, and a re-run that succeeded must not leave the earlier failure on display.
//
// Each version maps to `{ progress, failure }` with exactly one side filled in: `progress` while
// the build is still going, `failure` once it has finished without an APK. Versions whose newest
// run succeeded are absent entirely — that build attached its APK, so there is nothing to report.
export const fetchBuildStateByVersion = async ({
  owner = DEFAULT_GITHUB_OWNER,
  repo = DEFAULT_GITHUB_REPO,
  fetchImpl = fetch,
  now = Date.now(),
  expectedDurationMinutes = BUILD_DURATION_MINUTES,
} = {}) => {
  const runs = await fetchBuildWorkflowRuns({ owner, repo, fetchImpl });
  const byVersion = {};
  const seen = new Set();

  for (const run of runs) {
    const version = versionFromRun(run);
    // Runs arrive newest-first, so the first one we see for a version is the one that counts.
    // Mark it seen even when it yields no state (an active run with unusable timing, or a
    // successful one) — otherwise an older, superseded run would speak for the version.
    if (!version || seen.has(version)) {
      continue;
    }
    seen.add(version);

    if (isActiveRun(run)) {
      const progress = computeRunProgress(run, now, expectedDurationMinutes);
      if (progress) {
        byVersion[version] = { progress, failure: null };
      }
    } else if (isFailedRun(run)) {
      byVersion[version] = { progress: null, failure: describeFailedRun(run) };
    }
  }

  return byVersion;
};

// Returns a rough completion percentage for the most recently started active APK build run.
// Used to show the user that a release's APK is on its way when the tag exists but the asset is
// not uploaded yet.
//
// Returns null when there is no active run, when the API is unreachable, or when the timing data
// is unusable — callers should treat null as "no progress information available".
export const fetchBuildProgress = async (options = {}) => {
  const runs = await fetchActiveBuildRuns(options);
  return runs.length > 0 ? runs[0] : null;
};

// Like fetchBuildProgress, but returns a map of release version → build progress so that each
// release still awaiting its APK can surface its own CI build status. When more than one active
// run maps to the same version, the most recently started one wins (runs are pre-sorted
// newest-first). Versions that cannot be derived from a run are skipped.
export const fetchBuildProgressByVersion = async (options = {}) => {
  const runs = await fetchActiveBuildRuns(options);
  const byVersion = {};
  for (const progress of runs) {
    if (progress.version && !(progress.version in byVersion)) {
      byVersion[progress.version] = progress;
    }
  }
  return byVersion;
};

export const checkForAppUpdate = async ({
  currentVersion = APP_VERSION,
  owner = DEFAULT_GITHUB_OWNER,
  repo = DEFAULT_GITHUB_REPO,
  fetchImpl = fetch,
} = {}) => {
  const currentNormalized = normalizeVersion(currentVersion);
  if (!currentNormalized) {
    return {
      success: false,
      isUpdateAvailable: false,
      currentVersion,
      errorCode: 'invalid_current_version',
    };
  }

  const endpoint = `https://api.github.com/repos/${owner}/${repo}/releases?per_page=${MAX_RELEASES_TO_CHECK}`;

  try {
    const { ok, status, payload: releases } = await fetchJsonWithEtag(
      endpoint,
      {
        Accept: 'application/vnd.github+json',
        'User-Agent': `Penny/${currentNormalized}`,
        'X-GitHub-Api-Version': GITHUB_API_VERSION,
      },
      fetchImpl,
    );

    if (!ok) {
      return {
        success: false,
        isUpdateAvailable: false,
        currentVersion: currentNormalized,
        errorCode: status === 403 ? 'rate_limited' : 'http_error',
        httpStatus: status,
      };
    }

    if (!Array.isArray(releases) || releases.length === 0) {
      return {
        success: false,
        isUpdateAvailable: false,
        currentVersion: currentNormalized,
        errorCode: 'invalid_release_data',
      };
    }

    // Collect all releases newer than current. GitHub orders by publication date, not version,
    // so we scan all fetched releases rather than stopping at the first non-newer one.
    let bestRelease = null; // highest-version release with a downloadable APK
    let foundReleasesWithoutApk = false;
    const newerReleases = []; // all releases with version > current, for changelog
    const recentReleasesWithApk = []; // up to MAX_CHANGELOG_ENTRIES recent releases with APKs (any version)

    for (const release of releases) {
      const releaseVersion = parseVersionFromRelease(release);
      if (!releaseVersion) {
        continue;
      }

      const apkAsset = extractApkAsset(release.assets);
      // Resolve each release's own APK + checksum URLs so the UI can offer a per-release
      // install/download button, not just one action for the newest release.
      const checksumAsset = apkAsset ? extractChecksumAsset(release.assets, apkAsset.name) : null;
      const apkDownloadUrl = apkAsset ? apkAsset.browser_download_url : null;
      const apkChecksumUrl = checksumAsset ? checksumAsset.browser_download_url : null;

      // Collect recent releases with APKs for changelog display regardless of version
      if (apkAsset && release.body && recentReleasesWithApk.length < MAX_CHANGELOG_ENTRIES) {
        recentReleasesWithApk.push({ version: releaseVersion, notes: release.body, publishedAt: release.published_at || null, releaseUrl: release.html_url || null, downloadUrl: apkDownloadUrl, checksumUrl: apkChecksumUrl });
      }

      if (compareVersions(releaseVersion, currentNormalized) <= 0) {
        continue; // not newer than current — skip
      }

      newerReleases.push({ version: releaseVersion, notes: release.body || null, hasApk: !!apkAsset, publishedAt: release.published_at || null, releaseUrl: release.html_url || null, downloadUrl: apkDownloadUrl, checksumUrl: apkChecksumUrl });

      if (apkAsset && (!bestRelease || compareVersions(releaseVersion, bestRelease.version) > 0)) {
        bestRelease = {
          version: releaseVersion,
          downloadUrl: apkDownloadUrl,
          checksumUrl: apkChecksumUrl,
          releaseUrl: release.html_url || apkAsset.browser_download_url,
          publishedAt: release.published_at || null,
          releaseName: release.name || release.tag_name || null,
        };
      } else if (!apkAsset) {
        foundReleasesWithoutApk = true;
      }
    }

    const releasesUrl = `https://github.com/${owner}/${repo}/releases`;
    const recentReleaseNotes = recentReleasesWithApk.length > 0 ? recentReleasesWithApk : null;

    if (newerReleases.length === 0) {
      // Nothing newer found at all — either up to date or all releases lacked versions
      return {
        success: true,
        isUpdateAvailable: false,
        currentVersion: currentNormalized,
        releasesUrl,
        recentReleaseNotes,
      };
    }

    if (!bestRelease) {
      if (foundReleasesWithoutApk) {
        // The newer release(s) have no APK. Resolve each one's own CI build in a single request,
        // so a release can say whether its build is still running or has failed outright — a
        // failed build never attaches an APK, and without that distinction the release looks
        // identical to one whose build simply has not finished yet.
        const buildStateByVersion = await fetchBuildStateByVersion({ owner, repo, fetchImpl });
        // The most recently started *running* build is also surfaced top-level as
        // `buildProgress`, for the build-progress poller and legacy single-progress consumers.
        // Failures are deliberately absent from it: there is nothing left to poll for.
        const buildProgress = Object.values(buildStateByVersion)
          .map((state) => state.progress)
          .filter(Boolean)
          .sort((a, b) => new Date(b.startedAt || 0).getTime() - new Date(a.startedAt || 0).getTime())[0] || null;

        // Every newer release is listed, notes or no notes. A release whose build failed is
        // exactly the one the user needs to see, and release-please occasionally publishes a tag
        // with an empty body — filtering those out used to leave the panel with nothing to show
        // and drop it onto the generic "could not check updates" screen.
        const releaseNotes = newerReleases
          .map((r) => ({
            version: r.version,
            notes: r.notes,
            hasApk: r.hasApk,
            publishedAt: r.publishedAt || null,
            releaseUrl: r.releaseUrl || null,
            downloadUrl: r.downloadUrl || null,
            checksumUrl: r.checksumUrl || null,
            buildProgress: !r.hasApk ? (buildStateByVersion[r.version]?.progress || null) : null,
            buildFailure: !r.hasApk ? (buildStateByVersion[r.version]?.failure || null) : null,
          }));
        return {
          success: false,
          isUpdateAvailable: false,
          currentVersion: currentNormalized,
          errorCode: 'releases_without_apks',
          releaseNotes: releaseNotes.length > 0 ? releaseNotes : null,
          recentReleaseNotes: recentReleasesWithApk.length > 0 ? recentReleasesWithApk : null,
          releasesUrl,
          buildProgress,
        };
      }
      return {
        success: false,
        isUpdateAvailable: false,
        currentVersion: currentNormalized,
        errorCode: 'invalid_release_data',
      };
    }

    const releaseNotes = newerReleases
      .filter((r) => r.notes && r.hasApk)
      .map((r) => ({ version: r.version, notes: r.notes, publishedAt: r.publishedAt || null, releaseUrl: r.releaseUrl || null, downloadUrl: r.downloadUrl || null, checksumUrl: r.checksumUrl || null }));

    return {
      success: true,
      isUpdateAvailable: true,
      currentVersion: currentNormalized,
      latestVersion: bestRelease.version,
      downloadUrl: bestRelease.downloadUrl,
      checksumUrl: bestRelease.checksumUrl,
      releaseUrl: bestRelease.releaseUrl,
      publishedAt: bestRelease.publishedAt,
      releaseName: bestRelease.releaseName,
      releaseNotes: releaseNotes.length > 0 ? releaseNotes : null,
      releasesUrl,
      recentReleaseNotes,
    };

  } catch (error) {
    const isTimeout = error?.name === 'AbortError';
    return {
      success: false,
      isUpdateAvailable: false,
      currentVersion: currentNormalized,
      errorCode: isTimeout ? 'timeout' : 'network_error',
    };
  }
};

const APK_KEEP_COUNT = 3;

export const cleanupOldApks = async (cacheDir = FileSystem.cacheDirectory, keep = APK_KEEP_COUNT) => {
  const files = await FileSystem.readDirectoryAsync(cacheDir);
  const apkFiles = files.filter((f) => f.toLowerCase().endsWith('.apk'));

  if (apkFiles.length <= keep) {
    console.log(`[AppUpdate] apk cleanup: ${apkFiles.length} apk(s) found, none deleted (limit: ${keep})`);
    return;
  }

  const withInfo = await Promise.all(
    apkFiles.map(async (name) => {
      const uri = `${cacheDir}${name}`;
      const info = await FileSystem.getInfoAsync(uri);
      return { uri, modificationTime: info.modificationTime || 0 };
    }),
  );

  withInfo.sort((a, b) => b.modificationTime - a.modificationTime);

  const toDelete = withInfo.slice(keep);
  await Promise.all(toDelete.map(({ uri }) => FileSystem.deleteAsync(uri, { idempotent: true })));
  console.log(`[AppUpdate] apk cleanup: ${apkFiles.length} apk(s) found, ${toDelete.length} deleted (limit: ${keep})`);
};

export const listDownloadedApks = async (cacheDir = FileSystem.cacheDirectory) => {
  try {
    const files = await FileSystem.readDirectoryAsync(cacheDir);
    // A build for another CPU (left in the cache by an older version of the updater) cannot be
    // installed, so it is not offered.
    const apkFiles = files.filter((f) => f.toLowerCase().endsWith('.apk') && isApkForDevice(f));

    const withInfo = await Promise.all(
      apkFiles.map(async (name) => {
        const uri = `${cacheDir}${name}`;
        const info = await FileSystem.getInfoAsync(uri);
        const match = name.match(/(\d+)\.(\d+)\.(\d+)/);
        const version = match ? `${Number(match[1])}.${Number(match[2])}.${Number(match[3])}` : null;
        return {
          uri,
          filename: name,
          version,
          modificationTime: info.modificationTime || 0,
        };
      }),
    );

    return withInfo.sort((a, b) => b.modificationTime - a.modificationTime);
  } catch {
    return [];
  }
};

export const checkAlreadyDownloaded = async (downloadUrl, cacheDir = FileSystem.cacheDirectory) => {
  const raw = (downloadUrl.split('/').pop().split('?')[0]) || null;
  const filename = sanitizeFilename(raw);
  if (filename === 'penny-update.apk' && raw && !raw.toLowerCase().endsWith('.apk')) return null;
  const localUri = `${cacheDir}${filename}`;
  try {
    const info = await FileSystem.getInfoAsync(localUri);
    return (info.exists && info.size > 0) ? localUri : null;
  } catch {
    return null;
  }
};

// Removes a downloaded APK from the cache. Used when the user asks to fetch a release again
// because the cached copy is suspect: deleting first is what makes the next download start from
// scratch instead of reusing (or resuming onto) the file already sitting there.
export const deleteDownloadedApk = async (localUri) => {
  if (!localUri) return false;
  try {
    await FileSystem.deleteAsync(localUri, { idempotent: true });
    return true;
  } catch (e) {
    console.warn('[AppUpdate] could not delete the cached APK', e.message);
    return false;
  }
};

// Verifies the integrity of an APK already sitting in the cache for the given download URL.
// A previous download can be left truncated or corrupt (interrupted transfer, app killed
// mid-download, full disk), in which case offering "Install now" launches a broken installer
// that Android rejects with "There's a problem with the app file".
//
// Two layers of defence:
//   1. Checksum — when the release ships a .md5 we digest the file and compare (strongest signal).
//   2. Structure — when no checksum is usable (asset missing, unfetchable, or the digest failed)
//      we fall back to a lightweight ZIP-structure check that still catches truncated downloads.
// A file that fails either layer is deleted so callers re-download cleanly.
//
// `deepVerify: false` runs layer 2 only. Layer 1 still costs a network round trip for the
// checksum file, which is the part worth skipping on a path the user is waiting on; the digest
// itself is now a native call over the file and no longer the minute-long JS-thread freeze it
// was. Layer 2 needs no network at all: it reads 4 bytes and the trailing 64KB, and catches the
// truncation that actually breaks installs.
//
// Returns one of:
//   { exists: false }                          — no usable cached file (absent or zero-size)
//   { exists: false, corrupted: true }         — cached file failed verification and was deleted
//   { exists: true, uri, verified: true }      — checksum matched
//   { exists: true, uri, verified: false }     — checksum unavailable but the file is structurally intact
export const verifyCachedApk = async (
  downloadUrl,
  {
    checksumUrl = null,
    cacheDir = FileSystem.cacheDirectory,
    fetchImpl = fetch,
    deepVerify = true,
  } = {},
) => {
  const localUri = await checkAlreadyDownloaded(downloadUrl, cacheDir);
  if (!localUri) {
    return { exists: false };
  }

  // Layer 1: checksum verification when a checksum is available — the strongest proof.
  if (checksumUrl && deepVerify) {
    const filename = localUri.split('/').pop();
    const expectedHash = await fetchExpectedChecksum(checksumUrl, filename, fetchImpl);
    if (expectedHash) {
      // Only the hashing itself is guarded: an unreadable file leaves the verdict to the
      // structural check below, but once we have a hash its verdict is final — a failure to
      // delete must not be mistaken for a failure to hash.
      let actualHash = null;
      try {
        actualHash = await computeFileMd5(localUri);
      } catch (e) {
        console.warn('[AppUpdate] cached APK checksum computation failed; falling back to structure check', e.message);
      }
      if (actualHash && actualHash !== expectedHash) {
        await FileSystem.deleteAsync(localUri, { idempotent: true });
        console.warn('[AppUpdate] cached APK failed checksum; deleted corrupt file', localUri);
        return { exists: false, corrupted: true };
      }
      if (actualHash) {
        return { exists: true, uri: localUri, verified: true };
      }
    }
    // expectedHash null → checksum asset missing/unfetchable/unparseable; fall through to structure.
  }

  // Layer 2: no usable checksum — verify the file is a structurally complete ZIP/APK so we still
  // catch truncated or partially-written downloads.
  const intact = await verifyApkStructure(localUri);
  if (!intact) {
    await FileSystem.deleteAsync(localUri, { idempotent: true });
    console.warn('[AppUpdate] cached APK is structurally invalid; deleted corrupt file', localUri);
    return { exists: false, corrupted: true };
  }

  return { exists: true, uri: localUri, verified: false };
};

// Pre-built lookup table for base64 → 6-bit value. Avoids atob() + charCodeAt loop.
const BASE64_LOOKUP = (() => {
  const t = new Uint8Array(256);
  const s = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  for (let i = 0; i < 64; i++) t[s.charCodeAt(i)] = i;
  return t;
})();

// Decode a base64 string directly into a Uint8Array without an intermediate binary string.
const base64ToBytes = (b64) => {
  const len = b64.length;
  const padding = (b64[len - 1] === '=') + (b64[len - 2] === '=');
  const byteLen = (len >>> 2) * 3 - padding;
  const out = new Uint8Array(byteLen);
  let j = 0;
  for (let i = 0; i < len; i += 4) {
    const v = (BASE64_LOOKUP[b64.charCodeAt(i    )] << 18) |
              (BASE64_LOOKUP[b64.charCodeAt(i + 1)] << 12) |
              (BASE64_LOOKUP[b64.charCodeAt(i + 2)] <<  6) |
               BASE64_LOOKUP[b64.charCodeAt(i + 3)];
    if (j < byteLen) out[j++] = v >>> 16;
    if (j < byteLen) out[j++] = (v >>> 8) & 0xff;
    if (j < byteLen) out[j++] = v & 0xff;
  }
  return out;
};

// ZIP signatures, little-endian, in the byte order they appear on disk.
const ZIP_LOCAL_HEADER = [0x50, 0x4b, 0x03, 0x04]; // "PK\x03\x04" — first local file header
const ZIP_EOCD = [0x50, 0x4b, 0x05, 0x06];         // "PK\x05\x06" — End Of Central Directory record
// The EOCD is 22 bytes plus an optional comment of up to 0xFFFF bytes, so it lives within the
// last ~64KB of a valid archive. We never need to read more than this to find it.
const MAX_EOCD_SCAN = 22 + 0xffff; // 65557
const EOCD_MIN_SIZE = 22; // a ZIP with no entries is still at least one 22-byte EOCD record

// Checksum-independent integrity check for a cached APK. An APK is a ZIP archive: it must begin
// with a local file header (PK\x03\x04) and end with an End Of Central Directory record
// (PK\x05\x06) within the last ~64KB. A truncated or partially-written download — the usual cause
// of Android's "There's a problem with the app file" — is missing the trailing EOCD, so this
// catches exactly the corruption the OS installer would reject.
//
// Reads only the head (4 bytes) and tail (≤64KB), never the whole 30-50MB file, so it is cheap
// and OOM-safe. Returns true when the file looks intact OR when it cannot be inspected (a read
// error must not cause us to delete a possibly-good file — let other signals decide).
export const verifyApkStructure = async (fileUri) => {
  try {
    const info = await FileSystem.getInfoAsync(fileUri);
    const size = info?.size;
    if (!Number.isFinite(size) || size < EOCD_MIN_SIZE) {
      return false; // too small to be a valid APK/ZIP
    }

    const headB64 = await FileSystem.readAsStringAsync(fileUri, {
      encoding: FileSystem.EncodingType.Base64,
      position: 0,
      length: 4,
    });
    const head = base64ToBytes(headB64);
    if (head.length < 4 || !ZIP_LOCAL_HEADER.every((b, i) => head[i] === b)) {
      return false;
    }

    const tailLen = Math.min(size, MAX_EOCD_SCAN);
    const tailB64 = await FileSystem.readAsStringAsync(fileUri, {
      encoding: FileSystem.EncodingType.Base64,
      position: size - tailLen,
      length: tailLen,
    });
    const tail = base64ToBytes(tailB64);
    for (let i = tail.length - 4; i >= 0; i -= 1) {
      if (tail[i] === ZIP_EOCD[0] && tail[i + 1] === ZIP_EOCD[1]
        && tail[i + 2] === ZIP_EOCD[2] && tail[i + 3] === ZIP_EOCD[3]) {
        return true; // found the End Of Central Directory record — archive is complete
      }
    }
    return false; // no EOCD in the tail → truncated/corrupt
  } catch (e) {
    console.warn('[AppUpdate] APK structure check could not read file; skipping', e.message);
    return true; // unable to determine → do not treat as corrupt
  }
};

// An md5sum-format digest: 32 lowercase hex characters.
const MD5_HEX = /^[0-9a-f]{32}$/i;

// Digest of a file, computed by the platform rather than in JavaScript.
//
// expo-file-system's `md5` option streams the file through a platform MessageDigest, so a 55MB
// APK costs one native call, constant memory and no JS-thread work. What it replaced
// was a pure-JS SHA-256: Hermes ships no Web Crypto and no native digest, so every
// byte of the APK had to be base64-decoded and run through 64 rounds of hand-written mixing on
// the JS thread. That loop, not the download, was most of the wait an update took.
//
// MD5 is the right digest here because this is a corruption check, not a security boundary.
// The checksum file sits in the same GitHub release, behind the same TLS, as the APK it
// describes — anyone who can swap one can swap the other — so it never established
// authenticity. That is Android's job, and the installer does it properly by verifying the
// APK's own signature over the whole file. What this needs to catch is a truncated or damaged
// download before the installer rejects it with "There's a problem with the app file", and for
// that MD5 is exactly as good as SHA-256 and roughly a hundred times cheaper.
export const computeFileMd5 = async (fileUri) => {
  const info = await FileSystem.getInfoAsync(fileUri, { md5: true });
  if (!info?.exists || !Number.isFinite(info?.size) || info.size <= 0) {
    throw new Error('Cannot hash file: missing, empty, or unreadable');
  }
  if (typeof info.md5 !== 'string' || !MD5_HEX.test(info.md5)) {
    // A platform that answers without a digest (or with a malformed one) must not be read as
    // "hash of an empty file" — that would silently fail every comparison below.
    throw new Error('Cannot hash file: no digest returned');
  }
  return info.md5.toLowerCase();
};

// How long to wait for the checksum file. Release assets come from GitHub's CDN, which on a weak
// mobile connection will accept the socket and then stall without ever failing; a bare fetch
// there hangs forever, and the caller hangs with it.
//
// Far more patient than UPDATE_CHECK_TIMEOUT_MS on purpose. The file is ~100 bytes, so a slow
// read here is a stalled connection rather than a slow link, and nobody is watching a spinner
// on it: every caller has either just downloaded 50MB or is about to install it. Giving up
// early would mean installing an APK that nothing has checked, which is the opposite of the
// point — the deadline is here to break a stall, not to abandon a connection still moving.
const CHECKSUM_FETCH_TIMEOUT_MS = 30000;

// Downloads the md5sum-format checksum file and returns the expected hex digest for apkFilename.
// Returns null if the checksum cannot be fetched or parsed. The format is the one every *sum
// tool writes — "<hex>  <name>", one entry per line — so only the digest's width changed when
// the release pipeline started publishing an .md5 beside the .sha256 it already published.
export const fetchExpectedChecksum = async (checksumUrl, apkFilename, fetchImpl = fetch) => {
  try {
    const response = await fetchWithTimeout(checksumUrl, {}, CHECKSUM_FETCH_TIMEOUT_MS, fetchImpl);
    if (!response.ok) return null;
    const text = await response.text();
    for (const line of text.trim().split('\n')) {
      const parts = line.trim().split(/\s+/);
      if (parts.length < 2) continue;
      const hash = parts[0];
      const name = parts[parts.length - 1].replace(/^\*/, ''); // strip binary-mode indicator
      if ((name === apkFilename || name.endsWith(`/${apkFilename}`)) && MD5_HEX.test(hash)) {
        return hash.toLowerCase();
      }
    }
    return null;
  } catch {
    return null;
  }
};

// Re-exported so the update service stays the one import a caller needs for both the work and
// the reason it failed; the codes themselves live with their messages in utils/updateErrors.
export { UPDATE_ERROR };

// expo-intent-launcher permits a single in-flight activity and rejects a second launch until the
// first one's result arrives. Its ActivityAlreadyStartedException carries the code; the message is
// matched too so a reworded (or re-wrapped) rejection still gets the remedy that actually helps.
const isActivityBusyError = (error) => /ACTIVITY_ALREADY_STARTED/i.test(error?.code || '')
  || /already started/i.test(error?.message || '');

// How long to wait for the installer's activity result before treating the launch as done.
// Android reports a result when the user leaves the installer, but that is not something we may
// depend on, so waiting for it is strictly a courtesy: by the time this elapses the installer is
// on screen and the download flow has nothing left to do.
const INSTALLER_RESULT_TIMEOUT_MS = 2500;

// One retry covers the honest race — two taps in quick succession, the first result still in
// flight. A launcher left wedged by a result that never arrives will not recover from a retry,
// and that case gets its own error code so the UI can say what actually helps.
const INSTALLER_RETRY_DELAY_MS = 500;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Refuses a file whose name says it is built for a CPU this device does not have. The release
// listing never offers one (see extractApkAsset), but one can still be in the cache from before,
// or arrive through a stale link; Android would reject it as INSTALL_FAILED_NO_MATCHING_ABIS.
const assertApkMatchesDevice = (fileName) => {
  if (isApkForDevice(fileName)) return;
  throw updateError(
    UPDATE_ERROR.INCOMPATIBLE_APK,
    `${fileName} is built for ${apkAbiOf(fileName)}; this device runs ${(getSupportedAbis() || DEFAULT_ABIS).join(', ')}`,
  );
};

// What can be known about an install without starting it: that the APK is a build for this
// device and still on disk. A build listed in the panel can be gone by the time it is tapped —
// the cache is the OS's to reclaim, and our own cleanup prunes it. That needs its own verdict:
// telling the user to "install it again from the downloaded builds" when there is nothing left to
// install sends them round a loop that cannot end.
const assertInstallable = async (localUri) => {
  assertApkMatchesDevice(String(localUri).split('/').pop());
  const info = await FileSystem.getInfoAsync(localUri).catch(() => null);
  if (info && (!info.exists || info.size === 0)) {
    throw updateError(UPDATE_ERROR.FILE_MISSING, `APK is no longer on disk: ${localUri}`);
  }
};

// Everything that would refuse an install before it starts, asked before the pre-update backup
// so a tap that is going to be refused does not write a copy of the database first. Throws the
// same errors launchApkInstaller would.
export const preflightInstall = async (localUri, { silent = canInstallSilently() } = {}) => {
  await assertInstallable(localUri);
  if (silent && isInstallBusy()) {
    throw updateError(UPDATE_ERROR.UPDATE_IN_PROGRESS, 'An install is still being handed to Android');
  }
};

// Hands the APK to Android's package installer.
//
// Two things about that handoff went wrong in the field (report of 2026-09-12, where every update
// attempt died silently just after the checksum step):
//
//   1. FLAG_ACTIVITY_NEW_TASK. Asking for a result from an activity launched into a new task is
//      something Android refuses: it cancels the result the instant the installer starts. That
//      cancellation races expo-intent-launcher's own bookkeeping, which stores the promise it
//      intends to resolve *after* calling startActivityForResult — so the result can be delivered
//      before there is anything to resolve, and the promise then stays pending for the life of
//      the process. The await here never returned (the update froze on "Verifying APK"), and
//      every later launch was refused as "already started". The installer has no need of its own
//      task, since we start it from our own activity, so the flag is gone.
//   2. Nothing may depend on that result arriving at all. The race below counts "no result yet"
//      as a successful launch, which is what it is.
// `silent` is the caller's decision when it already made one (canInstallSilently), so a single
// tap is not judged twice with answers that could differ in between.
export const launchApkInstaller = async (localUri, {
  timeoutMs = INSTALLER_RESULT_TIMEOUT_MS,
  silent = canInstallSilently(),
} = {}) => {
  await assertInstallable(localUri);

  // Where Android lets Penny update itself without its confirmation screen, do that. Everything
  // below is the system installer, which stays the route on Android 11 and older, on a build
  // without the native module, and until the user has allowed Penny to install apps (that
  // screen is the one that asks for it).
  if (silent) {
    const { status } = await installSilently(localUri);
    console.log(`[AppUpdate] silent install for ${localUri}: ${status}`);
    return { resultDelivered: status !== 'pending', silent: true, status };
  }

  let contentUri;
  try {
    contentUri = await FileSystem.getContentUriAsync(localUri);
  } catch (e) {
    throw updateError(
      UPDATE_ERROR.INSTALL_FAILED,
      `Could not expose the APK to the installer: ${e.message}`,
      e,
    );
  }

  const startInstaller = () => IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
    data: contentUri,
    flags: 1, // FLAG_GRANT_READ_URI_PERMISSION — the installer reads the APK through our provider
    type: 'application/vnd.android.package-archive',
  });

  let outcome = await settleWithin(startInstaller(), timeoutMs);
  if (outcome.status === 'rejected' && isActivityBusyError(outcome.error)) {
    // The one retry covers the honest race: a launch whose result is still in flight. If that
    // result lands during the wait, the retry succeeds and the installer opens — which is what
    // the user asked for by tapping install, so re-opening it is the right outcome, not a
    // surprise. A launcher wedged for good fails again and gets its own error code below.
    console.warn('[AppUpdate] installer activity busy; retrying once');
    await wait(INSTALLER_RETRY_DELAY_MS);
    outcome = await settleWithin(startInstaller(), timeoutMs);
  }

  if (outcome.status === 'rejected') {
    const busy = isActivityBusyError(outcome.error);
    console.error('[AppUpdate] could not start the installer:', outcome.error?.message);
    throw updateError(
      busy ? UPDATE_ERROR.INSTALLER_BUSY : UPDATE_ERROR.INSTALL_FAILED,
      busy
        ? 'Another installer activity is still pending'
        : `Installer could not be started: ${outcome.error?.message}`,
      outcome.error,
    );
  }

  console.log(`[AppUpdate] installer launched for ${localUri} (${outcome.status === 'resolved' ? 'result delivered' : 'awaiting user'})`);
  return { resultDelivered: outcome.status === 'resolved' };
};

// The name the UI installs by; the launch mechanics live in launchApkInstaller.
export const installApk = (localUri, options) => launchApkInstaller(localUri, options);

// A snapshot of the data taken just before an update installs, kept under documents as
// pre_update_<timestamp>.json (the newest three). Never throws: a backup that fails is logged
// and the install goes ahead, as it always has.
export const backupBeforeUpdate = async () => {
  try {
    const { createBackup } = await import('./BackupRestore');
    const snapshot = await createBackup();
    const snapshotTimestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
    const snapshotUri = `${FileSystem.documentDirectory}pre_update_${snapshotTimestamp}.json`;
    await FileSystem.writeAsStringAsync(snapshotUri, JSON.stringify(snapshot, null, 2));
    console.log('[AppUpdate] Pre-update backup saved:', snapshotUri);

    try {
      const allFiles = await FileSystem.readDirectoryAsync(FileSystem.documentDirectory);
      const snapshots = allFiles
        .filter((name) => name.startsWith('pre_update_') && name.endsWith('.json'))
        .sort();
      const excess = snapshots.slice(0, Math.max(0, snapshots.length - 3));
      for (const name of excess) {
        await FileSystem.deleteAsync(`${FileSystem.documentDirectory}${name}`, { idempotent: true });
        console.log('[AppUpdate] Deleted old pre-update snapshot:', name);
      }
    } catch (cleanupError) {
      console.warn('[AppUpdate] Failed to clean up old pre-update snapshots:', cleanupError);
    }
  } catch (backupError) {
    console.warn('[AppUpdate] Pre-update backup failed; proceeding with install:', backupError.message);
  }
};

// Downloads, verifies and backs up, then installs. With deferSilentInstall, an install that would
// skip Android's confirmation screen (and the backup before it) is left to the caller instead
// ({ installDeferred: true }):
// with no screen in the way it would close Penny the moment a background download finished,
// in the middle of whatever the user was doing. The system installer's screen is a question of
// its own, so that route still installs straight away.
export const downloadAndInstallApk = async (downloadUrl, onProgress, {
  checksumUrl = null,
  fetchImpl = fetch,
  onPhaseChange = null,
  deferSilentInstall = false,
} = {}) => {
  const raw = (downloadUrl.split('/').pop().split('?')[0]) || null;
  const filename = sanitizeFilename(raw);
  // Before any bytes move: an APK for another CPU is not worth 50MB of mobile data.
  assertApkMatchesDevice(filename);
  const localUri = `${FileSystem.cacheDirectory}${filename}`;

  // The transfer reports the size it is working towards on every progress tick. Remembering the
  // last one gives the check below an expected size for free, with no extra request and nothing
  // to parse.
  let expectedBytes = 0;

  const downloadResumable = FileSystem.createDownloadResumable(
    downloadUrl,
    localUri,
    {},
    ({ totalBytesWritten, totalBytesExpectedToWrite }) => {
      if (totalBytesExpectedToWrite > 0) {
        expectedBytes = totalBytesExpectedToWrite;
        if (onProgress) {
          onProgress(totalBytesWritten / totalBytesExpectedToWrite);
        }
      }
    },
  );

  const result = await downloadResumable.downloadAsync();
  if (!result?.uri) {
    throw updateError(UPDATE_ERROR.DOWNLOAD_FAILED, 'Download failed');
  }
  console.log('[AppUpdate] download finished:', result.uri);

  // A file shorter than the transfer announced is a truncated download, full stop — and this
  // costs one stat call, so it runs before the checksum round trip rather than after it. Only
  // "short" is a verdict: a file that came out longer than announced is something other than a
  // cut-off transfer, and the checksum and structure checks below are better placed to judge it.
  if (expectedBytes > 0) {
    const downloaded = await FileSystem.getInfoAsync(result.uri).catch(() => null);
    if (downloaded?.exists && Number.isFinite(downloaded.size) && downloaded.size < expectedBytes) {
      // The short file is the verdict; a cleanup that fails must not turn it into an untyped
      // error the UI can only describe as "something went wrong".
      try {
        await FileSystem.deleteAsync(result.uri, { idempotent: true });
      } catch (e) {
        console.warn('[AppUpdate] could not delete the truncated APK', e.message);
      }
      throw updateError(
        UPDATE_ERROR.INCOMPLETE_DOWNLOAD,
        `Downloaded APK is incomplete (${downloaded.size} of ${expectedBytes} bytes) — file deleted`,
      );
    }
  }

  let verified = false;
  if (checksumUrl) {
    const expectedHash = await fetchExpectedChecksum(checksumUrl, filename, fetchImpl);
    if (expectedHash) {
      // Hashing reads the file, so it can still fail on a device whose cache was reclaimed
      // under it. Treat that as "unable to verify" rather than a download failure — the
      // structural check below is the floor that keeps a broken file from reaching the
      // installer. A hash we did get, though, is the last word: nothing after this may install
      // a file it disagrees with.
      let actualHash = null;
      try {
        onPhaseChange?.('verifying');
        actualHash = await computeFileMd5(result.uri);
      } catch (e) {
        console.warn('[AppUpdate] checksum computation failed; falling back to structure check', e.message);
      }
      if (actualHash && actualHash !== expectedHash) {
        try {
          await FileSystem.deleteAsync(result.uri, { idempotent: true });
        } catch (e) {
          console.warn('[AppUpdate] could not delete the mismatched APK', e.message);
        }
        throw updateError(UPDATE_ERROR.CHECKSUM_MISMATCH, 'APK checksum mismatch — file discarded');
      }
      verified = !!actualHash;
    } else {
      console.warn('[AppUpdate] checksum file unavailable; falling back to structure check');
    }
  }

  console.log(`[AppUpdate] checksum verification: ${verified ? 'passed' : 'unavailable'}`);

  // Nothing proved this download whole, so at least confirm it is a complete archive. A truncated
  // APK is what Android rejects with "There's a problem with the app file"; deleting it here is
  // what makes the next attempt re-download instead of offering to install the same broken file.
  if (!verified) {
    if (!(await verifyApkStructure(result.uri))) {
      await FileSystem.deleteAsync(result.uri, { idempotent: true });
      throw updateError(UPDATE_ERROR.INCOMPLETE_DOWNLOAD, 'Downloaded APK is incomplete — file deleted');
    }
  }

  const silent = canInstallSilently();
  if (deferSilentInstall && silent) {
    // The backup waits too: it belongs to the moment of the install, which may be days away if
    // the user picks "Later", and an older snapshot would miss everything entered since.
    await cleanupOldApks();
    console.log('[AppUpdate] update ready; installing waits for the user to tap Install');
    return { localUri: result.uri, installDeferred: true };
  }

  onPhaseChange?.('backing_up');
  await backupBeforeUpdate();
  await cleanupOldApks();

  await launchApkInstaller(result.uri, { silent });
  return { localUri: result.uri, installDeferred: false };
};
