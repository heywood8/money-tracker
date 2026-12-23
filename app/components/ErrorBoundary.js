/* global __DEV__ */
import React from 'react';
import PropTypes from 'prop-types';
import { View, Text, StyleSheet } from 'react-native';
import Tappable from './Tappable';
import { captureException } from '../services/sentry';
import { DESTRUCTIVE } from '../styles/semanticColors';
import { DEFAULT_ACCENT_ID, accentColors } from '../styles/accentPresets';
import { BUTTON, BUTTON_TEXT } from '../styles/componentStyles';
import { FONT_SIZE } from '../styles/designTokens';

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('Error Boundary caught an error:', error, errorInfo);
    // Report to Sentry (no-op when Sentry is not configured).
    captureException(error, {
      contexts: {
        react: { componentStack: errorInfo?.componentStack },
      },
    });
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      return (
        <View style={styles.container}>
          <Text style={styles.title}>Something went wrong</Text>
          <Text style={styles.message}>
            {"We're sorry for the inconvenience. Please try restarting the app."}
          </Text>
          <Tappable style={styles.button} onPress={this.handleReset} accessibilityRole="button">
            <Text style={styles.buttonText}>Try Again</Text>
          </Tappable>
          {typeof __DEV__ !== 'undefined' && __DEV__ && this.state.error && (
            <Text style={styles.error}>
              {this.state.error.toString()}
            </Text>
          )}
        </View>
      );
    }

    return this.props.children;
  }
}

const styles = StyleSheet.create({
  button: {
    ...BUTTON,
    // Not the user's accent: this renders because the tree below the providers
    // threw, so it cannot read them. The default preset, as a plain value.
    backgroundColor: accentColors(DEFAULT_ACCENT_ID, 'light').primary,
  },
  buttonText: {
    ...BUTTON_TEXT,
    color: '#fff',
  },
  container: {
    alignItems: 'center',
    backgroundColor: '#fff',
    flex: 1,
    justifyContent: 'center',
    padding: 20,
  },
  error: {
    color: DESTRUCTIVE.light,
    fontFamily: 'monospace',
    fontSize: FONT_SIZE.sm,
    marginTop: 20,
  },
  message: {
    color: '#666',
    fontSize: FONT_SIZE.base,
    marginBottom: 24,
    textAlign: 'center',
  },
  title: {
    color: '#111',
    fontSize: FONT_SIZE.xxl,
    fontWeight: 'bold',
    marginBottom: 12,
  },
});

export default ErrorBoundary;

ErrorBoundary.propTypes = {
  children: PropTypes.node,
};
