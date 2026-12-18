// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CACHED_MODEL_KEY, modelPreview, readCachedModel, RestoreModelPrompt } from './RestoreModelPrompt';

afterEach(cleanup);

function storageWith(value: string | null) {
  return { getItem: (key: string) => (key === CACHED_MODEL_KEY ? value : null) };
}

describe('readCachedModel', () => {
  it('returns the cached model', () => {
    expect(readCachedModel(storageWith('features\n    Car'))).toBe('features\n    Car');
  });

  it('ignores a missing or blank cache', () => {
    expect(readCachedModel(storageWith(null))).toBeNull();
    expect(readCachedModel(storageWith('  \n '))).toBeNull();
    expect(readCachedModel(undefined)).toBeNull();
  });
});

describe('modelPreview', () => {
  it('keeps short models whole', () => {
    expect(modelPreview('features\n    Car\n')).toBe('features\n    Car');
  });

  it('cuts long models and says how much is left out', () => {
    const text = Array.from({ length: 12 }, (_, i) => `line ${i}`).join('\n');
    const preview = modelPreview(text, 3);
    expect(preview.split('\n')).toEqual(['line 0', 'line 1', 'line 2', '… (9 more lines)']);
  });
});

describe('RestoreModelPrompt', () => {
  it('shows the cached model and restores it', () => {
    const onRestore = vi.fn();
    const onDiscard = vi.fn();
    render(<RestoreModelPrompt cachedModel={'features\n    Car'} onRestore={onRestore} onDiscard={onDiscard} />);

    expect(screen.getByRole('dialog', { name: 'Restore your last model?' })).toBeTruthy();
    expect(screen.getByLabelText('Cached model preview').textContent).toContain('Car');
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    expect(onRestore).toHaveBeenCalledOnce();
    expect(onDiscard).not.toHaveBeenCalled();
  });

  it('starts a new model from the button or Escape', () => {
    const onDiscard = vi.fn();
    render(<RestoreModelPrompt cachedModel="features" onRestore={vi.fn()} onDiscard={onDiscard} />);

    fireEvent.click(screen.getByRole('button', { name: 'Start new model' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onDiscard).toHaveBeenCalledTimes(2);
  });
});
