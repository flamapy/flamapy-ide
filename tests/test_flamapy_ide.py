import json
import os

import pytest
from flamapy.core.exceptions import FlamaException, NoCompatibleBackendError
import flamapy_ide
from flamapy_ide import (
    process_uvl_file, execute_facade_operation,
    execute_facade_operation_with_config, feature_tree,
    execute_export_transformation,
    execute_import_transformation, get_model_information,
    get_model_information_json, get_metric, get_metric_names,
    get_configuration_distribution, get_feature_inclusion_probabilities,
)

# Test to process a UVL file (valid). Validation is intentionally cheap: model
# metrics are no longer embedded in its payload (see get_model_information_json).
def test_process_uvl_file_valid():
    file_path = './tests/test_models/uvlfile.uvl'
    result = process_uvl_file(file_path)
    result_data = json.loads(result)
    assert result_data['valid'] == True
    assert 'modelInformation' not in result_data

# Test to process a UVL file (invalid)
def test_process_uvl_file_invalid():
    file_path = './tests/test_models/invalidfile.uvl'
    result = process_uvl_file(file_path)

    result_data = json.loads(result)
    assert result_data['valid'] == False
    assert 'errors' in result_data

# Test to get model information
def test_get_model_information():
    file_path = './tests/test_models/uvlfile.uvl'
    process_uvl_file(file_path)  

    result = get_model_information()

    assert result['Average Branching Factor'] == 2
    assert result['Leaf Number'] == 2
    assert result['Estimated Number of Configurations'] == 4
    assert result['Max Depth'] == 1
    assert result['Atomic Sets'] == [['A'], ['B'], ['C']]
    assert result['Core Features'] == ['A']
    assert result['Leaf Features'] == ['B', 'C']

# The worker requests metrics through the JSON wrapper; it must round-trip.
def test_get_model_information_json():
    process_uvl_file('./tests/test_models/uvlfile.uvl')
    result = json.loads(get_model_information_json())
    assert result['Leaf Number'] == 2
    assert result['Core Features'] == ['A']

# Typed models have no exact atomic sets: the rest of the information is still there.
def test_get_model_information_typed_model():
    process_uvl_file('./public/assets/models/pizza.uvl')
    result = json.loads(get_model_information_json())
    assert result['Atomic Sets'].startswith('Not available')
    assert result['Leaf Number'] == 11
    assert {'Pizza', 'SpicyLvl', 'Normal'} <= set(result['Core Features'])

# Test the generic facade dispatcher (replaces the former execute_pysat_operation path:
# analysis operations are now addressed by facade method name + optional backend).
@pytest.mark.parametrize('name,args,expected', [
    ('count_leafs', {}, 2),
    ('max_depth', {}, 1),
    ('leaf_features', {}, ['B', 'C']),
    ('atomic_sets', {}, ['A', 'B', 'C']),
    ('satisfiable', {'backend': 'sat'}, True),
    ('dead_features', {'backend': 'sat'}, []),
    ('configurations', {'backend': 'sat'}, ['A', 'A, C', 'A, B, C']),
    ('configurations_number', {'backend': 'sat'}, 3),
    ('configurations_number', {'backend': 'bdd'}, 3),
    ('homogeneity', {}, 2 / 3),
    ('variant_features', {}, ['B', 'C']),
    ('feature_ancestors', {'feature_name': 'C'}, ['A']),
    ('configurations_with_n_features', {'n': 1}, ['A']),
])
def test_execute_facade_operation(name, args, expected):
    file_path = './tests/test_models/uvlfile.uvl'
    process_uvl_file(file_path)
    result = execute_facade_operation(name, json.dumps(args))

    assert isinstance(result, str)
    parsed = json.loads(result)
    if isinstance(parsed, list) and isinstance(expected, list):
        assert sorted(parsed) == sorted(expected)
    else:
        assert parsed == expected

# Test the config-input facade dispatcher (replaces the former execute_configurator_operation
# path: the UI's {feature: value} mapping is passed straight to the facade, which accepts a
# mapping in place of a file path).
@pytest.mark.parametrize('name,config,expected', [
    ('satisfiable_configuration', {'A': True}, True),
    ('satisfiable_configuration', {'A': False}, False),
    ('satisfiable_configuration', {'A': True, 'B': False}, True),
    ('commonality', {'A': True}, 1.0),
])
def test_execute_facade_operation_with_config(name, config, expected):
    process_uvl_file('./tests/test_models/uvlfile.uvl')
    configs = {'configuration_path': config}
    result = execute_facade_operation_with_config(name, json.dumps(configs))

    assert isinstance(result, str)
    assert json.loads(result) == expected


# Diagnosis runs from model + configuration (no test case): a selection that violates the
# B => C constraint must yield a non-empty diagnosis.
def test_execute_facade_operation_with_config_diagnosis():
    process_uvl_file('./tests/test_models/uvlfile.uvl')
    configs = {'configuration_path': {'A': True, 'B': True, 'C': False}}
    result = execute_facade_operation_with_config('diagnosis', json.dumps(configs))

    parsed = json.loads(result)
    assert isinstance(parsed, list)
    assert any('Diagnos' in item for item in parsed)

# Test export transformation
@pytest.mark.parametrize('format',['afm','json','gfm.json','sxfm','uvl'])
def test_execute_export_transformation(format):
    result = execute_export_transformation(format)

    assert result is not None

# Test import transformation
@pytest.mark.parametrize('file_extension,file_path', [('xml', './tests/test_models/requires.xml'),
                                                      ('gfm.json', './tests/test_models/Truck.gfm.json'),
                                                      ('uvl','./tests/test_models/uvlfile.uvl')])
def test_execute_import_transformation(file_extension, file_path):
    with open(file_path) as file:
        file_content = file.read()  

    result = execute_import_transformation(file_extension, file_content)

    assert result is not None

def test_get_configuration_distribution():
    process_uvl_file('./tests/test_models/uvlfile.uvl')
    result = get_configuration_distribution()
    assert 'x' in result
    assert 'y' in result
    assert 'descriptive_statistics' in result
    assert len(result['x']) == len(result['y'])
    assert isinstance(result['descriptive_statistics'], dict)


def test_get_feature_inclusion_probabilities():
    process_uvl_file('./tests/test_models/uvlfile.uvl')
    result = get_feature_inclusion_probabilities()
    assert 'x' in result
    assert 'y' in result
    assert 'colors' in result
    assert len(result['x']) == len(result['y']) == len(result['colors'])
    assert all(0.0 <= v <= 100.0 for v in result['y'])


def test_dict_result_serializes_as_list():
    """A facade op returning a dict (feature_inclusion_probability) must serialise to a
    list of 'feature: probability' strings, not [object Object]."""
    process_uvl_file('./tests/test_models/uvlfile.uvl')
    result = execute_facade_operation('feature_inclusion_probability')
    parsed = json.loads(result)
    assert isinstance(parsed, list)
    assert all(isinstance(item, str) and ':' in item for item in parsed)


def test_feature_tree():
    process_uvl_file('./tests/test_models/uvlfile.uvl')
    
    from flamapy_ide import fm
    root = fm.fm_model.root
    
    result = feature_tree(root)
    
    assert result['name'] == root.name, "Root name does not match"
    assert result['attributes']['isMandatory'] == root.is_mandatory(), "isMandatory attribute does not match"
    assert result['attributes']['isOptional'] == root.is_optional(), "isOptional attribute does not match"
    assert result['attributes']['isAbstract'] == root.is_abstract, "isAbstract attribute does not match"

def test_feature_tree_has_the_attributes(tmp_path):
    model = tmp_path / 'model.uvl'
    model.write_text("features\n"
                     "    A {cost 12, note 'two words', ok true, v [1, 'x'], n {a 1, c {d 2.5}}, flag}\n"
                     "        optional\n"
                     "            B\n")
    assert json.loads(process_uvl_file(str(model)))['valid']
    tree = feature_tree(flamapy_ide.fm.fm_model.root)
    assert [(a['name'], a['value']) for a in tree['attributes']['attributes']] == [
        ('cost', '12'), ('note', 'two words'), ('ok', 'true'), ('v', '[1, x]'),
        ('n.a', '1'), ('n.c.d', '2.5'), ('flag', 'true')]
    assert tree['children'][0]['attributes']['attributes'] == []


def test_feature_tree_tells_the_groups_apart(tmp_path):
    model = tmp_path / 'model.uvl'
    model.write_text("features\n    A\n"
                     "        or\n            B\n            C\n"
                     "        alternative\n            D\n            E\n"
                     "        optional\n            F\n"
                     "        [2..3]\n            G\n            H\n            I\n")
    assert json.loads(process_uvl_file(str(model)))['valid']
    tree = feature_tree(flamapy_ide.fm.fm_model.root)
    assert tree['attributes']['relations'] == [
        {'min': 1, 'max': 2, 'size': 2}, {'min': 1, 'max': 1, 'size': 2},
        {'min': 0, 'max': 1, 'size': 1}, {'min': 2, 'max': 3, 'size': 3}]
    assert [child['name'] for child in tree['children']] == list('BCDEFGHI')


# The catalog describes every input of an operation for the IDE's input form
# (InputSpec kinds), with the descriptor's doc as the operation's tooltip.
def test_plugin_catalog_input_specs():
    from flamapy_ide import get_plugin_catalog
    operations = {op['method']: op for op in json.loads(get_plugin_catalog())['operations']}
    sampling = operations['sampling']
    assert sampling['inputs'] == [
        {'name': 'size', 'kind': 'integer', 'label': 'Size', 'required': True},
        {'name': 'with_replacement', 'kind': 'boolean', 'label': 'With replacement',
         'required': False, 'default': False},
    ]
    assert sampling['doc']
    assert operations['feature_ancestors']['inputs'][0]['kind'] == 'feature'


# These operations take an optional partial configuration, which the input form cannot ask
# for: only that input is left out, not the operation. The ones that need a configuration
# are run from the configuration panel.
def test_plugin_catalog_optional_configuration():
    from flamapy_ide import get_plugin_catalog
    operations = {op['method']: op for op in json.loads(get_plugin_catalog())['operations']}
    for name in ('configurations', 'configurations_number'):
        assert operations[name]['inputs'] == []
        assert 'bdd' in operations[name]['backends']
    assert 'sampling' in operations
    assert not {'satisfiable_configuration', 'commonality', 'filter'} & set(operations)


# Only the solvers make a tab, not the diagnosis plugin that comes with flamapy-sat.
def test_plugin_catalog_solvers():
    from flamapy_ide import get_plugin_catalog
    assert [p['backend'] for p in json.loads(get_plugin_catalog())['plugins']] == ['bdd', 'sat', 'z3']


# with_data returns the display text plus the raw result as plain JSON data.
def test_execute_facade_operation_with_data():
    process_uvl_file('./tests/test_models/uvlfile.uvl')
    plain = json.loads(execute_facade_operation('backbone', '{}'))
    both = json.loads(execute_facade_operation('backbone', '{}', True))
    assert both['display'] == plain
    assert both['data'] == {'core': ['A'], 'dead': []}


# Python writes no integer of more than 4,300 digits unless it is told to.
def test_counts_have_more_digits_than_python_allows_by_default(tmp_path):
    model = tmp_path / 'large.uvl'
    model.write_text('features\n\tRoot\n\t\toptional\n' + ''.join(f'\t\t\tF{i}\n' for i in range(15000)))
    process_uvl_file(str(model))
    count = json.loads(execute_facade_operation('estimated_number_of_configurations', '{}', False, True))
    assert count['value'] == str(2 ** 15000)
    assert json.loads(execute_facade_operation('estimated_number_of_configurations')) == 2 ** 15000


# A list of records (e.g. from a plugin operation) is a table with a column per key.
def test_records_as_view():
    from flamapy_ide import _result_view
    assert _result_view('records', [{'name': 'a', 'size': 1}, {'name': 'b', 'extra': [1, 2]}]) == {
        'kind': 'table', 'columns': ['Name', 'Size', 'Extra'],
        'rows': [['a', 1, None], ['b', None, '1, 2']]}


# as_view returns an OperationResult, so the output panel shows flamapy's operations with
# the same views as plugin operations: configurations, tables or text.
def test_execute_facade_operation_as_view():
    process_uvl_file('./tests/test_models/uvlfile.uvl')
    view = lambda name, args={}: json.loads(execute_facade_operation(name, json.dumps(args), False, True))
    configurations = view('configurations')
    assert configurations['kind'] == 'configurations'
    # Features in the model's order, not the solver's.
    assert {tuple(c['selected']) for c in configurations['configurations']} == {
        ('A',), ('A', 'C'), ('A', 'B', 'C')}
    # Sampling yields {feature: bool} dicts: configurations too, with the deselected ones.
    sample = view('sampling', {'size': 2})
    assert sample['kind'] == 'configurations'
    assert all('deselected' in c or len(c['selected']) == 3 for c in sample['configurations'])
    sat = {'provenance': {'exact': True, 'solver': 'sat'}}
    assert view('minimum_configuration') == {'kind': 'configuration', 'selected': ['A'], **sat}
    assert view('core_features', {'backend': 'sat'}) == {'kind': 'table', 'columns': ['Core features'], 'rows': [['A']], **sat}
    assert view('dead_features')['rows'] == []
    probability = view('feature_inclusion_probability')
    assert probability['columns'] == ['Name', 'Feature inclusion probability']
    assert ['A', 1.0] in probability['rows']
    assert view('backbone')['rows'] == [['core', 'A'], ['dead', '']]
    assert view('satisfiable', {'backend': 'sat'}) == {'kind': 'text', 'value': 'True', **sat}
    assert view('estimated_number_of_configurations')['provenance'] == {
        'exact': False, 'caveats': ['approximate algorithm']}
    assert view('no_such_operation') == {'kind': 'text', 'value': "Unknown operation 'no_such_operation'."}


# A solver that would ignore constraints refuses the model: the message is for the IDE's
# user, who has solver tabs and no arguments to pass.
def test_refusals_name_the_solver_to_choose():
    process_uvl_file('./public/assets/models/pizza.uvl')
    with pytest.raises(NoCompatibleBackendError, match='SAT would ignore .* Choose the Z3 solver instead'):
        execute_facade_operation('satisfiable', '{"backend": "sat"}', False, True)
    with pytest.raises(NoCompatibleBackendError, match='No installed solver can run this operation exactly'):
        execute_facade_operation('atomic_sets')


def test_errors_have_no_advice_on_arguments(tmp_path):
    model = tmp_path / 'model.uvl'
    model.write_text('features\n    R\n        optional\n            A\n            A\n')
    [error] = json.loads(process_uvl_file(str(model)))['errors']
    assert "'A' is declared twice" in error and error.endswith('Correct the model.')
    model.write_text('features\n    R\n        optional\n            A\n        or\n            B\n            C\n')
    process_uvl_file(str(model))
    with pytest.raises(FlamaException, match='without restructuring the model') as refusal:
        execute_export_transformation('gfm.json')
    assert '=True' not in str(refusal.value)
    process_uvl_file('./public/assets/models/pizza.uvl')
    with pytest.raises(FlamaException, match='The UVL writer keeps them.$'):
        execute_export_transformation('gfm.json')


# The charts use a BDD, which ignores the constraints on numbers: they must say so.
@pytest.mark.parametrize('chart', [get_configuration_distribution, get_feature_inclusion_probabilities])
def test_charts_say_when_they_are_not_exact(chart):
    process_uvl_file('./tests/test_models/uvlfile.uvl')
    assert chart()['provenance'] == {'exact': True, 'solver': 'bdd'}
    process_uvl_file('./public/assets/models/pizza.uvl')
    provenance = chart()['provenance']
    assert not provenance['exact'] and 'ignored' in provenance['caveats'][0]


# Counts over 2**53 would reach JavaScript as BigInts, which the chart cannot draw; over
# 10**308 they do not fit in a float either.
@pytest.mark.parametrize('n_features', [60, 1100])
def test_distribution_of_very_many_configurations(tmp_path, n_features):
    model = tmp_path / 'model.uvl'
    model.write_text('features\n\tR\n\t\toptional\n' + ''.join(f'\t\t\tF{i}\n' for i in range(n_features)))
    process_uvl_file(str(model))
    chart = get_configuration_distribution()
    assert chart['unit'] == 'percent'
    assert all(isinstance(share, float) for share in chart['y'])
    assert sum(chart['y']) == pytest.approx(100)
    assert chart['descriptive_statistics']['Mean'] == pytest.approx(n_features / 2 + 1)


def test_auto_says_when_a_model_is_too_large_for_it(tmp_path):
    model = tmp_path / 'model.uvl'
    model.write_text('features\n\tR\n\t\toptional\n' + ''.join(f'\t\t\tF{i}\n' for i in range(1100)))
    process_uvl_file(str(model))
    with pytest.raises(NoCompatibleBackendError, match='has 1101 features.*To try anyway, choose the BDD solver'):
        execute_facade_operation('configurations_number')


@pytest.mark.parametrize('extension,content,reason', [
    ('json', '{"a": ', 'not well formed: Expecting value: line 1 column 7'),
    ('gfm.json', '{"a": 1}', "has no 'features'"),
    ('xml', 'hello', 'not well formed: syntax error: line 1'),
    ('xml', '<a></a>', 'not a feature model in the .xml format'),
    ('fide', '<a></a>', 'No root feature found'),
    ('afm', 'hello', 'AFM syntax error at line 1:0'),
])
def test_failed_import_says_why(extension, content, reason):
    with pytest.raises(FlamaException) as error:
        execute_import_transformation(extension, content)
    assert reason in str(error.value)
    assert not os.path.exists('import.' + extension)


def test_import_of_unknown_format():
    with pytest.raises(Exception, match='not_supported'):
        execute_import_transformation('doc', '')


def test_metrics_one_by_one_are_the_model_information():
    process_uvl_file('./tests/test_models/uvlfile.uvl')
    assert {name: json.loads(get_metric(name)) for name in json.loads(get_metric_names())} \
        == get_model_information()


def test_accents_are_valid(tmp_path):
    path = tmp_path / 'model.uvl'
    path.write_text('// Un catálogo pequeño\nfeatures\n    "Tamaño"\n', encoding='utf-8')
    assert json.loads(process_uvl_file(str(path))) == {'valid': True}


@pytest.mark.parametrize('model,lines', [
    ('features\n    _A\n', ['2:4']),  # the reader would skip the character
    ('features\n    A@\n        optional\n            B$\n', ['2:5', '4:13']),
    ('features\n    A\n        optionall\n            B\n    }\n', ['3:8']),
])
def test_syntax_errors_have_their_lines(tmp_path, model, lines):
    path = tmp_path / 'model.uvl'
    path.write_text(model)
    result = json.loads(process_uvl_file(str(path)))
    assert not result['valid']
    for line in lines:
        assert any('Line {} '.format(line) in error for error in result['errors'])


def test_valid_models_do_not_need_the_slow_parser(monkeypatch):
    monkeypatch.setattr(flamapy_ide, '_syntax_problems', lambda path: pytest.fail('slow parser'))
    assert json.loads(process_uvl_file('./tests/test_models/uvlfile.uvl'))['valid']
