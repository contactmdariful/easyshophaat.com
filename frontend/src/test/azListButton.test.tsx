import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import AzListButton from '@/components/admin/azizbazar/AzListButton';

const call = vi.hoisted(() => vi.fn(async () => ({ mixed: false, amount: 1560, amount_type: 'customer_total', customer_paid: 0, errors: [], preview: { can_place: true, problems: [] }, risk: null })));
vi.mock('@/lib/teamFunction', () => ({ invokeFunction: call }));

const view = (info?: Parameters<typeof AzListButton>[0]['info']) =>
  render(<QueryClientProvider client={new QueryClient()}><AzListButton orderId="o1" info={info} /></QueryClientProvider>);

describe('Aziz Bazar in the orders list', () => {
  it('shows nothing for an order without an Aziz Bazar item', () => {
    expect(view().container.innerHTML).toBe('');
  });

  it('only previews on the first press; sending needs the confirm window', async () => {
    view({ state: 'send', number: null, stage: null });
    fireEvent.click(screen.getByRole('button', { name: /send to aziz bazar/i }));
    expect(await screen.findByRole('button', { name: /confirm and send/i })).toBeTruthy();
    expect(call).toHaveBeenCalledTimes(1);
    expect(call).toHaveBeenCalledWith('azizbazar', { action: 'order_preview', order_id: 'o1' });
  });

  it('has no button once sent, and offers the parcel ID for a booked order', () => {
    view({ state: 'sent', number: 'RS-1', stage: 'confirmed' });
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText(/RS-1/)).toBeTruthy();
    view({ state: 'send', booked: true, number: null, stage: null });
    expect(screen.getByRole('button', { name: /send parcel id/i })).toBeTruthy();
  });
});
