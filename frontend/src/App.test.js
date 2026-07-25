import { render, screen } from '@testing-library/react';
import React from 'react';
import App from './App';

test('renders app element without crashing', () => {
  // Try to render the app component
  const { container } = render(<App />);
  expect(container).toBeInTheDocument();
});
