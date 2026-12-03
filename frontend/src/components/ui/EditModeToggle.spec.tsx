// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EditModeToggle } from './EditModeToggle';

afterEach(cleanup);

describe('EditModeToggle', () => {
  it('offers to start editing when it is off', () => {
    render(<EditModeToggle on={false} onChange={() => {}} noun="רעיונות" />);
    expect(
      screen.getByRole('button', { name: 'עריכת רעיונות' }),
    ).toHaveAttribute('aria-pressed', 'false');
  });

  it('offers to stop when it is on', () => {
    render(<EditModeToggle on onChange={() => {}} noun="רעיונות" />);
    expect(
      screen.getByRole('button', { name: 'סיום עריכה' }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('reports the flipped value when tapped', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<EditModeToggle on={false} onChange={onChange} noun="רשומות" />);
    await user.click(screen.getByRole('button', { name: 'עריכת רשומות' }));
    expect(onChange).toHaveBeenCalledWith(true);
  });
});
