// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

// @ts-expect-error untyped JSX
import ModelInformationPanel from './ModelInformationPanel.jsx';

afterEach(cleanup);

function setup() {
  let changed = () => {};
  let validated = (_result: { valid: boolean }) => {};
  const signals: AbortSignal[] = [];
  const waiting: Array<{ name: string; resolve(value: unknown): void; reject(error: Error): void }> = [];
  const analysis = {
    validation: { valid: true },
    onValidationChange: (listener: () => void) => ((changed = listener), { dispose() {} }),
    validateNow: () => new Promise<{ valid: boolean }>((resolve) => (validated = resolve)),
    describeError: (error: Error) => `Error: ${error.message}`,
  };
  const worker = {
    call: (action: string, name: string, options: { signal: AbortSignal }) =>
      action === 'getMetricNames'
        ? Promise.resolve(['Leaves', 'Core', 'Atomic'])
        : new Promise((resolve, reject) => {
            signals.push(options.signal);
            waiting.push({ name, resolve, reject });
          }),
  };
  const onError = vi.fn();
  render(<ModelInformationPanel analysis={analysis} worker={worker} onError={onError} />);
  async function compute() {
    await act(async () => void fireEvent.click(screen.getByText(/compute metrics/)));
    expect((screen.getByText('Validating…') as HTMLButtonElement).disabled).toBe(true);
    await act(async () => validated({ valid: true }));
  }
  return { waiting, signals, onError, compute, change: () => act(() => changed()) };
}
const text = () => document.body.textContent;

it('shows each metric when it is ready, and goes on after one that fails', async () => {
  const { waiting, onError, compute } = setup();
  await compute();
  expect(text()).toMatch(/Leaves:Computing….*Core:Waiting….*Atomic:Waiting…/);
  await act(async () => waiting[0]!.resolve(7));
  expect(text()).toMatch(/Leaves:7.*Core:Computing…/);
  await act(async () => waiting[1]!.reject(new Error('boom')));
  expect(text()).toMatch(/Core:Error: boom.*Atomic:Computing…/);
  expect(onError).not.toHaveBeenCalled();
});

it('keeps what it has when the user stops it', async () => {
  const { waiting, onError, compute } = setup();
  await compute();
  await act(async () => waiting[0]!.resolve(7));
  await act(async () => waiting[1]!.reject(new Error('KeyboardInterrupt')));
  expect(text()).toMatch(/Leaves:7.*Core:Stopped.*Atomic:Stopped/);
  expect(waiting).toHaveLength(2);
  expect(onError).toHaveBeenCalledOnce();
});

it('gives up when the model changes', async () => {
  const { waiting, signals, onError, compute, change } = setup();
  await compute();
  change();
  expect(signals[0]!.aborted).toBe(true);
  await act(async () => waiting[0]!.resolve(7));
  expect(text()).not.toContain('Leaves');
  expect(waiting).toHaveLength(1);
  expect(onError).not.toHaveBeenCalled();
});
