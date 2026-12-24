import { describe, expect, it } from 'vitest';
import type { OperationRun } from '@flamapy/ide-plugin-api';
import { marksOf } from './marks';

const known = new Set(['Shop', 'Ssl', 'Gone', 'Card, or cash', 'Price']);
const run = (id: string, result: OperationRun['result']): OperationRun => ({ id, label: 'Label', args: {}, result });
const table = (rows: unknown[][], columns = ['x']) => ({ kind: 'table' as const, columns, rows });
const features = (r: OperationRun) => marksOf(r, known)?.map((mark) => mark.features);

describe('what an operation marks', () => {
  it('is the features it lists, the problems in their own colours', () => {
    const [dead] = marksOf(run('dead_features', table([['Gone']])), known)!;
    const [optional] = marksOf(run('false_optional_features', table([['Ssl']])), known)!;
    const [core] = marksOf(run('core_features', table([['Shop'], ['Ssl']])), known)!;
    expect([dead!.features, optional!.features, core!.features]).toEqual([['Gone'], ['Ssl'], ['Shop', 'Ssl']]);
    expect(new Set([dead!.color, optional!.color, core!.color]).size).toBe(3);
  });

  it('says when there are none', () => {
    expect(features(run('dead_features', table([])))).toEqual([[]]);
    expect(features(run('all_feature_bounds', table([])))).toBeUndefined();
  });

  it('reads the backbone, also names with commas', () => {
    const rows = [['core', 'Shop, Card, or cash, Ssl'], ['dead', 'Gone']];
    expect(features(run('backbone', table(rows, ['Name', 'Backbone'])))).toEqual([['Shop', 'Card, or cash', 'Ssl'], ['Gone']]);
  });

  it('finds the features of the operations of other plugins', () => {
    expect(features(run('acme.find', table([[1, 'Shop'], [2, 'Gone']], ['#', 'Feature'])))).toEqual([['Shop', 'Gone']]);
    expect(features(run('acme.find', { kind: 'configuration', selected: ['Shop', 'Price = 3'] }))).toEqual([['Shop', 'Price']]);
  });

  it('is nothing when the result is not about features', () => {
    expect(marksOf(run('atomic_sets', table([['Shop, Ssl'], ['Gone']])), known)).toBeNull();
    expect(marksOf(run('configurations_number', { kind: 'text', value: '3' }), known)).toBeNull();
    expect(marksOf(run('configurations', { kind: 'configurations', configurations: [] }), known)).toBeNull();
    expect(marksOf(run('satisfiable', { kind: 'text', value: 'True' }), known)).toBeNull();
    expect(features(run('satisfiable', { kind: 'text', value: 'False' }))).toEqual([['Shop']]);
  });
});
