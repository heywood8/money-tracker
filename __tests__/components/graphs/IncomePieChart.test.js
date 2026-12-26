import React from 'react';
import { Text } from 'react-native';
import { render, within } from '@testing-library/react-native';
import IncomePieChart from '../../../app/components/graphs/IncomePieChart';
import { CHART_SIZE } from '../../../app/utils/donutRing';

jest.mock('../../../app/contexts/DisplaySettingsContext', () => ({
  useDisplaySettings: jest.fn(() => ({ hideBalances: false })),
}));

jest.mock('../../../assets/currencies.json', () => ({
  USD: { decimal_digits: 2, symbol: '$' },
}));

const mockColors = {
  primary: '#007AFF',
  text: '#111111',
  mutedText: '#666666',
  border: '#e6e6e6',
};

const mockData = [
  { name: 'Salary', amount: 3000, color: '#7c83fd', icon: 'briefcase', categoryId: '1', hasChildren: false },
  { name: 'Freelance', amount: 800, color: '#7cfd9e', icon: 'laptop', categoryId: '2', hasChildren: false },
  { name: 'Other', amount: 60, color: '#aaa', icon: 'dots-horizontal', categoryId: '3', hasChildren: false },
];

const defaultProps = {
  colors: mockColors,
  t: (key) => key,
  loadingIncome: false,
  incomeChartData: mockData,
  selectedCurrency: 'USD',
  onLegendItemPress: jest.fn(),
  selectedIncomeCategory: 'all',
};

beforeEach(() => jest.clearAllMocks());

describe('IncomePieChart', () => {
  it('renders loading state when loadingIncome is true', async () => {
    const { getByText } = await render(<IncomePieChart {...defaultProps} loadingIncome={true} />);
    expect(getByText('loading_operations')).toBeTruthy();
  });

  it('does not render donut chart when loading', async () => {
    const { queryByTestId } = await render(<IncomePieChart {...defaultProps} loadingIncome={true} />);
    expect(queryByTestId('donut-chart')).toBeNull();
  });

  it('renders empty state text when incomeChartData is empty', async () => {
    const { getByText } = await render(<IncomePieChart {...defaultProps} incomeChartData={[]} />);
    expect(getByText('no_income_data')).toBeTruthy();
  });

  it('renders DonutChart when data is present', async () => {
    const { getByTestId } = await render(<IncomePieChart {...defaultProps} />);
    expect(getByTestId('donut-chart')).toBeTruthy();
  });

  // Regression: the row used to centre its children, so the donut's vertical
  // offset followed the legend's height and it jumped whenever the category
  // count changed — most visibly when switching between the income and expense
  // tabs of the same panel.
  it('anchors the donut to the top of the row so it does not move with the legend', async () => {
    const { getByTestId } = await render(<IncomePieChart {...defaultProps} />);

    // donut → the layer that spins it in → its own column (which also holds the
    // drill-down chip) → the row
    const row = getByTestId('donut-chart').parent.parent.parent;
    const rowStyle = Object.assign({}, ...[].concat(row.props.style));

    expect(rowStyle.alignItems).toBe('flex-start');
  });

  it('renders legend category names', async () => {
    const { getByText } = await render(<IncomePieChart {...defaultProps} />);
    expect(getByText('Salary')).toBeTruthy();
    expect(getByText('Freelance')).toBeTruthy();
  });

  it('renders arc icons for above-threshold segments', async () => {
    // Salary 77.9%, Freelance 20.8% — both above 10%
    const { queryAllByTestId } = await render(<IncomePieChart {...defaultProps} />);
    expect(queryAllByTestId('icon-briefcase').length).toBeGreaterThan(0);
    expect(queryAllByTestId('icon-laptop').length).toBeGreaterThan(0);
  });

  it('does not render arc icon for below-threshold segment', async () => {
    // Other 1.6% — below 10%
    const { queryAllByTestId } = await render(<IncomePieChart {...defaultProps} />);
    expect(queryAllByTestId('icon-dots-horizontal').length).toBe(0);
  });

  // The drill-down chip used to be an overlay on the tab strip, where it covered
  // the tab's own title. It now travels with the chart body.
  describe('drill-down chip', () => {
    const chip = <Text testID="category-chip">Salary</Text>;

    it('places the chip under the donut rather than beside the legend', async () => {
      const { getByTestId } = await render(
        <IncomePieChart {...defaultProps} categoryChip={chip} />,
      );

      const donut = getByTestId('donut-chart').parent;
      const column = donut.parent;
      const columnStyle = Object.assign({}, ...[].concat(column.props.style));

      // Same column as the donut, capped at the donut's width, and after it
      expect(within(column).getByTestId('category-chip')).toBeTruthy();
      expect(columnStyle.width).toBe(CHART_SIZE);
      expect(column.children.indexOf(donut)).toBe(0);
    });

    it('keeps the chip reachable when the drill-down bottoms out in a list', async () => {
      const { getByTestId } = await render(
        <IncomePieChart {...defaultProps} isLeafCategory={true} operations={[]} categoryChip={chip} />,
      );

      expect(getByTestId('category-chip')).toBeTruthy();
    });

    it('keeps the chip reachable while the category loads', async () => {
      const { getByTestId } = await render(
        <IncomePieChart {...defaultProps} loadingIncome={true} categoryChip={chip} />,
      );

      expect(getByTestId('category-chip')).toBeTruthy();
    });

    it('keeps the chip reachable when the category has no data', async () => {
      const { getByTestId } = await render(
        <IncomePieChart {...defaultProps} incomeChartData={[]} categoryChip={chip} />,
      );

      expect(getByTestId('category-chip')).toBeTruthy();
    });
  });

  describe('leaf category (operations list)', () => {
    const operations = [
      { id: '1', amount: '3000.00', date: '2024-01-15', description: 'Payday', type: 'income' },
    ];

    it('renders the operations list instead of the donut', async () => {
      const { getByText, queryByTestId } = await render(
        <IncomePieChart {...defaultProps} isLeafCategory={true} operations={operations} />,
      );
      expect(queryByTestId('donut-chart')).toBeNull();
      expect(getByText('Payday')).toBeTruthy();
      expect(getByText('$3,000.00')).toBeTruthy();
    });

    it('shows the empty state when the leaf has no operations', async () => {
      const { getByText, queryByTestId } = await render(
        <IncomePieChart {...defaultProps} isLeafCategory={true} operations={[]} />,
      );
      expect(queryByTestId('donut-chart')).toBeNull();
      expect(getByText('no_income_data')).toBeTruthy();
    });
  });
});
