import pytest
import json
from public.flamapy.flamapy_ide import (
    process_uvl_file, execute_facade_operation,
    execute_facade_operation_with_config, feature_tree,
    execute_export_transformation,
    execute_import_transformation, get_model_information,
    get_model_information_json,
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
    
    from public.flamapy.flamapy_ide import fm
    root = fm.fm_model.root
    
    result = feature_tree(root)
    
    assert result['name'] == root.name, "Root name does not match"
    assert result['attributes']['isMandatory'] == root.is_mandatory(), "isMandatory attribute does not match"
    assert result['attributes']['isOptional'] == root.is_optional(), "isOptional attribute does not match"
    assert result['attributes']['isAbstract'] == root.is_abstract, "isAbstract attribute does not match"

# The catalog describes every input of an operation for the IDE's input form
# (InputSpec kinds), with the descriptor's doc as the operation's tooltip.
def test_plugin_catalog_input_specs():
    from public.flamapy.flamapy_ide import get_plugin_catalog
    operations = {op['method']: op for op in json.loads(get_plugin_catalog())['operations']}
    sampling = operations['sampling']
    assert sampling['inputs'] == [
        {'name': 'size', 'kind': 'integer', 'label': 'Size', 'required': True},
        {'name': 'with_replacement', 'kind': 'boolean', 'label': 'With replacement',
         'required': False, 'default': False},
    ]
    assert sampling['doc']
    assert operations['feature_ancestors']['inputs'][0]['kind'] == 'feature'


# with_data returns the display text plus the raw result as plain JSON data.
def test_execute_facade_operation_with_data():
    process_uvl_file('./tests/test_models/uvlfile.uvl')
    plain = json.loads(execute_facade_operation('metrics', '{}'))
    both = json.loads(execute_facade_operation('metrics', '{}', True))
    assert both['display'] == plain
    assert isinstance(both['data'], list) and isinstance(both['data'][0], dict)
    assert {'name', 'result'} <= set(both['data'][0])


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
    assert view('minimum_configuration') == {'kind': 'configuration', 'selected': ['A']}
    assert view('core_features') == {'kind': 'table', 'columns': ['Core features'], 'rows': [['A']]}
    assert view('dead_features')['rows'] == []
    probability = view('feature_inclusion_probability')
    assert probability['columns'] == ['Name', 'Feature inclusion probability']
    assert ['A', 1.0] in probability['rows']
    metrics = view('metrics')
    assert metrics['kind'] == 'table' and metrics['columns'][:2] == ['Name', 'Documentation']
    assert view('satisfiable') == {'kind': 'text', 'value': 'True'}
    assert view('no_such_operation') == {'kind': 'text', 'value': "Unknown operation 'no_such_operation'."}


# ---------------------------------------------------------------------------------------------
# The StrongGraph backend (flamapy-stronggraph): the graphs of strong dependencies and conflicts.
# ---------------------------------------------------------------------------------------------
PHONE = './tests/test_models/phone.uvl'


def _view(name, args=None):
    return json.loads(execute_facade_operation(name, json.dumps(args or {}), False, True))


def _catalog():
    from public.flamapy.flamapy_ide import get_plugin_catalog
    return json.loads(get_plugin_catalog())


# Installing the plugin adds a solver backend and its operations, sorted in categories, and does not
# turn the built-in structural operations into analyses that need a backend.
def test_stronggraph_backend_is_in_the_catalog():
    catalog = _catalog()
    assert 'stronggraph' in [p['backend'] for p in catalog['plugins']]
    operations = {op['method']: op for op in catalog['operations']}
    sg = {m: op for m, op in operations.items() if m.startswith('sg_')}
    assert len(sg) >= 60
    assert all(op['backends'] == ['stronggraph'] and not op['structural'] for op in sg.values())
    assert {op['group'] for op in sg.values()} == {
        'Features', 'Hierarchy', 'Whole model', 'Conflicts', 'Configuration', 'Testing', 'Patterns'}
    # structural operations stay structural (the plugin must not implement their core interfaces)
    assert operations['atomic_sets']['structural'] and operations['atomic_sets']['backends'] == []
    # the core interfaces it does implement are selectable, so the SG tab gets them too
    assert 'stronggraph' in operations['core_features']['backends']
    assert 'stronggraph' in operations['dead_features']['backends']
    assert operations['core_features']['group'] is None


def test_stronggraph_labels_drop_the_plugin_prefix():
    operations = {op['method']: op for op in _catalog()['operations']}
    assert operations['sg_atomic_sets']['label'] == 'Atomic sets'
    assert operations['sg_feature_table']['label'] == 'Feature table'


# Inputs of the operations become form fields: features, numbers and fixed choices (enum).
def test_stronggraph_input_specs():
    operations = {op['method']: op for op in _catalog()['operations']}
    assert operations['sg_conflicts_of']['inputs'] == [
        {'name': 'feature', 'kind': 'feature', 'label': 'Feature', 'required': True}]
    graph = operations['sg_degree_distribution']['inputs'][0]
    assert graph['kind'] == 'enum' and graph['default'] == 'requires'
    assert [o['value'] for o in graph['options']] == ['requires', 'excludes', 'atleastone', 'skeleton']
    assert {'value': 'atleastone', 'label': 'At least one'} in graph['options']
    assert operations['sg_can_go_together']['inputs'][0]['kind'] == 'features'
    # operations that need typed-in tables or several versions have no form here
    for absent in ('sg_coverage', 'sg_teams', 'sg_compare', 'sg_growth', 'sg_subset'):
        assert absent not in operations


def test_stronggraph_operations_run_from_the_ide():
    process_uvl_file(PHONE)
    table = _view('sg_feature_table')
    assert table['kind'] == 'table'
    features = [row[table['columns'].index('Feature')] for row in table['rows']]
    assert sorted(features) == sorted(['LCD', 'OLED', 'GPS', 'Fast Charge', 'Camera', 'Front', 'Back'])
    # an operation with a feature input
    conflicts = _view('sg_conflicts_of', {'feature': 'LCD'})
    assert sorted(r[0] for r in conflicts['rows']) == ['Fast Charge', 'GPS', 'OLED']
    # a fixed choice and a scalar
    assert _view('sg_degree_distribution', {'graph': 'excludes', 'direction': 'in'})['kind'] == 'table'
    assert _view('sg_depth')['kind'] == 'text'
    # the core interfaces answer on the SG tab
    assert _view('core_features', {'backend': 'stronggraph'})['rows'] == [['Phone'], ['Screen']]
    assert _view('dead_features', {'backend': 'stronggraph'})['rows'] == []


def test_stronggraph_atomic_sets_are_lists_of_features():
    process_uvl_file(PHONE)
    sets = json.loads(execute_facade_operation('sg_atomic_sets', '{}'))
    assert isinstance(sets, list)
    assert all(isinstance(group, list) for group in sets)


# What the "Strong graphs" view draws.
def test_get_strong_graph():
    from public.flamapy.flamapy_ide import get_strong_graph
    process_uvl_file(PHONE)
    data = json.loads(json.dumps(get_strong_graph()))   # it has to be plain JSON
    assert data['name'] == 'Phone'
    assert data['engine'] in ('pysat', 'strong4vm')
    status = {f['name']: f['status'] for f in data['features']}
    assert status['Phone'] == 'core' and status['Screen'] == 'core' and status['GPS'] == 'variable'
    assert ['GPS', 'OLED'] in data['complete']['requires']
    assert ['Back', 'Camera'] in data['complete']['requires']
    assert sorted(map(sorted, data['complete']['excludes'])) == sorted(
        map(sorted, [['LCD', 'OLED'], ['Fast Charge', 'LCD'], ['GPS', 'LCD']]))
    # the reduced graphs are subsets of the complete ones, and smaller where there is something implied
    assert len(data['reduced']['requires']) <= len(data['complete']['requires'])
    assert all(pair in data['complete']['requires'] or pair[::-1] in data['complete']['requires']
               for pair in data['reduced']['requires'])
    assert data['complete']['atleastone'] is not None and data['reduced']['atleastone'] is not None
    for feature in data['features']:
        assert {'name', 'status', 'abstract', 'atomicSet'} <= set(feature)


def test_get_strong_graph_marks_atomic_sets_and_abstract_features():
    from public.flamapy.flamapy_ide import get_strong_graph
    process_uvl_file('./tests/test_models/uvlfile.uvl')
    data = get_strong_graph()
    assert data['atomicSets'] == [] and data['complete']['requires'] == [['B', 'C']]


def test_get_strong_graph_of_a_model_with_no_products_is_an_error_message():
    from public.flamapy.flamapy_ide import get_strong_graph
    process_uvl_file('./tests/test_models/void.uvl')
    data = get_strong_graph()
    assert list(data) == ['error'] and 'no products' in data['error']


# A model that changes is analysed again: the graphs are not stale.
def test_get_strong_graph_follows_the_model():
    from public.flamapy.flamapy_ide import get_strong_graph
    process_uvl_file(PHONE)
    first = get_strong_graph()
    process_uvl_file('./tests/test_models/uvlfile.uvl')
    assert get_strong_graph()['name'] != first['name']


# An analysis that refuses its inputs says why, as text: not a stack trace.
def test_stronggraph_refusals_are_shown_as_messages():
    process_uvl_file(PHONE)
    result = _view('sg_split_after', {'selected_features': ['GPS'], 'deselected_features': ['GPS']})
    assert result['kind'] == 'text' and 'cannot go together' in result['value']
    assert 'cannot go together' in execute_facade_operation(
        'sg_split_after', json.dumps({'selected_features': ['GPS'], 'deselected_features': ['GPS']}))
