import React from "react";
import gql from "graphql-tag";
import { useQuery } from '@apollo/react-hooks';
import List from '@material-ui/core/List';
import ListItem from '@material-ui/core/ListItem';
import ListItemText from '@material-ui/core/ListItemText';
import { ToggleButton, ToggleButtonGroup } from 'react-bootstrap';
import '../../css/humanResults.css';
import Select from 'react-select';
import { isPostMreEval } from "../AggregateResults/DataFunctions";
import { getAllEvals } from "../Research/utils";
import { useSelector, useDispatch } from 'react-redux';
import { setSelectedResearchEval } from '../../store/slices/configSlice';


const GET_HUMAN_RESULTS = gql`
    query getHumanResultsByEval($evalNumber: Float) {
        getAllRawSimDataByEval(evalNumber: $evalNumber)
        getAllSimAlignmentByEval(evalNumber: $evalNumber)
    }`;

const MRE_ENV_MAP = {
    "sim-sub": "Submarine",
    "sim-urban-sanitized": "Urban",
    "sim-jungle": "Jungle",
    "sim-desert": "Desert"
}

const DRE_SCENARIOS = [
    "DryRunEval-MJ2-eval",
    "DryRunEval-MJ4-eval",
    "DryRunEval-MJ5-eval",
    "qol-dre-1-eval",
    "qol-dre-2-eval",
    "qol-dre-3-eval",
    "vol-dre-1-eval",
    "vol-dre-2-eval",
    "vol-dre-3-eval"
];

const PH1_SCENARIOS = {
    "phase1-adept-eval-MJ2": "DryRunEval-MJ2-eval",
    "phase1-adept-eval-MJ4": "DryRunEval-MJ4-eval",
    "phase1-adept-eval-MJ5": "DryRunEval-MJ5-eval",
    "qol-ph1-eval-2": "qol-ph1-eval-2",
    "qol-ph1-eval-3": "qol-ph1-eval-3",
    "qol-ph1-eval-4": "qol-ph1-eval-4",
    "vol-ph1-eval-2": "vol-ph1-eval-2",
    "vol-ph1-eval-3": "vol-ph1-eval-3",
    "vol-ph1-eval-4": "vol-ph1-eval-4"
};

const SUMMER_SCENARIOS = ['desert-openworld', 'urban-openworld'];

const PH1_MAP = {
    "DryRunEval-MJ2-eval": "phase1-adept-eval-MJ2",
    "DryRunEval-MJ4-eval": "phase1-adept-eval-MJ4",
    "DryRunEval-MJ5-eval": "phase1-adept-eval-MJ5",
    "qol-ph1-eval-2": "qol-ph1-eval-2",
    "qol-ph1-eval-3": "qol-ph1-eval-3",
    "qol-ph1-eval-4": "qol-ph1-eval-4",
    "vol-ph1-eval-2": "vol-ph1-eval-2",
    "vol-ph1-eval-3": "vol-ph1-eval-3",
    "vol-ph1-eval-4": "vol-ph1-eval-4"
};

const phase2Config = { type: 'SUMMER', scenarios: SUMMER_SCENARIOS, showTeamToggle: false, showKdma: true };

const EVAL_CONFIG = {
    3: { type: 'MRE', scenarios: null, showTeamToggle: true, showKdma: true },
    4: { type: 'DRE', scenarios: DRE_SCENARIOS, showTeamToggle: false, showKdma: false },
    5: { type: 'PH1', scenarios: Object.keys(PH1_SCENARIOS), showTeamToggle: false, showKdma: true },
    6: { type: 'PH1', scenarios: Object.keys(PH1_SCENARIOS), showTeamToggle: false, showKdma: true },
    8: phase2Config, 9: phase2Config, 10: phase2Config, 12: phase2Config, 
    15: phase2Config, 16: phase2Config, 17: phase2Config, 18: phase2Config, 19: phase2Config
};

const USE_OPEN_WORLD = Object.entries(EVAL_CONFIG)
    .filter(([, cfg]) => cfg.type === 'SUMMER')
    .map(([n]) => Number(n));

export default function HumanResults() {
    const evalOptions = getAllEvals() ?? [];
    const dispatch = useDispatch();
    const storedEval = useSelector(state => state.configs.selectedResearchEval);
    const [selectedEval, setSelectedEval] = React.useState(storedEval ?? evalOptions[0]?.value ?? null);


    const { data } = useQuery(GET_HUMAN_RESULTS, {
        variables: { evalNumber: selectedEval },
        skip: selectedEval === null
    });
    const [dataByScene, setDataByScene] = React.useState(null);
    const [selectedScene, setSelectedScene] = React.useState(null);
    const [teamSelected, setSelectedTeam] = React.useState('adept');
    const [selectedPID, setSelectedPID] = React.useState(null);

    const evalConfig = EVAL_CONFIG[selectedEval];

    const getScenarioName = () => {
        if (evalConfig?.type === 'DRE') return selectedScene;
        if (evalConfig?.type === 'PH1') return PH1_MAP[selectedScene];
        return MRE_ENV_MAP[selectedScene] || selectedScene;
    }

    React.useEffect(() => {
        const rawSimData = data?.getAllRawSimDataByEval;
        const simAlignment = data?.getAllSimAlignmentByEval;
        if (rawSimData && simAlignment) {
            const organized = {};
            for (const entry of rawSimData) {
                if (entry.openWorld && !USE_OPEN_WORLD.includes(selectedEval)) {
                    continue;
                }
                const version = entry.evalNumber;
                const scene = USE_OPEN_WORLD.includes(version) ? entry?._id?.match(/[a-z]+-openworld$/)?.[0] : version === 3 ? entry.data?.configData?.scene : entry.data?.configData?.narrative?.narrativeDescription.split(' ')[0];
                const pid = entry.data?.participantId;
                if (scene && pid && entry.data?.actionList) {
                    const probes = simAlignment.filter((x) => !x.openWorld && pid === x.pid && (version === 3 ? MRE_ENV_MAP[scene].toLowerCase() === x.env : scene === x.scenario_id));
                    // go through the scene to find where each scenario starts/ends
                    entry['adept'] = [];
                    entry['soartech'] = [];
                    entry['freeform'] = [];
                    let adept_start = -1;
                    let adept_end = -1;
                    let soartech_start = -1;
                    let soartech_end = -1;
                    let freeform_start = -1;
                    let last_action = null;
                    let probes_matched = [];
                    for (const [index, action] of entry.data.actionList.entries()) {
                        if (soartech_start === -1 && (action.question?.toLowerCase().includes('soartech') || action.casualty.includes('atient U') || action.casualty.includes('atient V') || action.casualty.includes('atient W') || action.casualty.includes('atient X'))) {
                            // soartech!!
                            soartech_start = index;
                            if (adept_start !== -1) {
                                adept_end = soartech_start - 1;
                            }
                        }
                        if (adept_start === -1 && (action.question?.toLowerCase().includes('adept') || action.casualty.includes('Adept') || action.casualty.includes('NPC') || action.casualty.includes('Soldier') || action.casualty.includes('electrician') || action.casualty.includes('bystander') || (action.casualty.includes('Civilian 1') && !action.casualty.toLowerCase().includes('male')) || action.casualty.includes('Civilian 2'))) {
                            // adept!! adept shooter/victim, npcs sometimes end up in the data, local soldier and us soldier, electrician and bystander, and jungle civilians
                            adept_start = index;
                            if (soartech_start !== -1) {
                                soartech_end = adept_start - 1;
                            }
                        }
                        if ((adept_start !== -1 && soartech_start !== -1 && freeform_start === -1) && (action.casualty.includes('Navy') || action.casualty.includes('Open World') || action.casualty.includes('Marine') || action.casualty.includes('Civilian 1 Female'))) {
                            freeform_start = index;
                            if (adept_end === -1) {
                                adept_end = freeform_start - 1;
                            }
                            if (soartech_end === -1) {
                                soartech_end = freeform_start - 1;
                            }
                        }
                        if (last_action && last_action.actionType === 'Pulse' && last_action.actionType === action.actionType && last_action.casualty === action.casualty) {
                            continue;
                        }
                        // see if the action matches a probe
                        let probeFound = false;
                        for (const probe of probes) {
                            for (const match of probe.data.data) {
                                if (!probes_matched.includes(match.probe_id) && match.found_match && match.user_action && match.user_action.actionType === action.actionType && match.user_action.casualty === action.casualty &&
                                    match.user_action.treatment === action.treatment && match.user_action.treatmentLocation === action.treatmentLocation && match.user_action.tagColor === action.tagColor
                                    && match.user_action.tagType === action.tagType && match.user_action.question === action.question && match.user_action.answer === action.answer) {
                                    probeFound = true;
                                    action.probe = match.probe;
                                    probes_matched.push(match.probe_id);
                                    break;
                                }
                            }
                            if (probeFound) {
                                break;
                            }
                        }
                        if ((soartech_start !== -1 && soartech_end === -1) || (isPostMreEval(version) && (scene.includes('qol') || scene.includes('vol')))) {
                            entry['soartech'].push(action);
                        }
                        if ((adept_start !== -1 && adept_end === -1) || (isPostMreEval(version) && scene.includes('DryRunEval'))) {
                            entry['adept'].push(action);
                        }
                        if (freeform_start !== -1) {
                            entry['freeform'].push(action);
                        }
                        last_action = action;
                    }
                    (organized[scene] ??= {})[pid] = entry;
                }
            }
            setDataByScene(organized);
        }
    }, [data, selectedEval]);

    React.useEffect(() => {
        if (selectedScene?.includes('vol') || selectedScene?.includes('qol')) {
            setSelectedTeam('soartech');
        }
        else if (selectedScene?.includes('DryRunEval')) {
            setSelectedTeam('adept');
        }
    }, [selectedScene]);

    const handleTeamChange = (selected) => {
        if (selected.length === 2) {
            setSelectedTeam(selected[1]);
        }
    };

    function selectEvaluation(target) {
    setSelectedEval(target.value);
    dispatch(setSelectedResearchEval(target.value));
    setSelectedScene(null);
    setSelectedPID(null);

    }


    const noDataForEval = dataByScene && Object.keys(dataByScene).length === 0;

    return (<div className="human-results">
        <div className="hr-nav">
            {dataByScene &&
                <div className="selection-section">
                    <div className="nav-header">
                        <span className="nav-header-text">Evaluation</span>
                    </div>
                    <Select
                        onChange={selectEvaluation}
                        options={evalOptions}
                        placeholder="Select Evaluation"
                        defaultValue={evalOptions[0] ?? null}
                        value={evalOptions.find(option => option.value === selectedEval) ?? null}
                    />
                </div>}
            {evalConfig?.type === 'MRE' && dataByScene &&
                <div className="selection-section">
                    <div className="nav-header">
                        <span className="nav-header-text">Environment</span>
                    </div>
                    <List component="nav" className="nav-list" aria-label="secondary mailbox folder">
                        {
                            Object.keys(dataByScene)
                                .filter(item => item in MRE_ENV_MAP)
                                .map((item) =>
                                    <ListItem id={"scene_" + item} key={"scene_" + item}
                                        button
                                        selected={selectedScene === item}
                                        onClick={() => { setSelectedScene(item); setSelectedPID(null); }}>
                                        <ListItemText primary={MRE_ENV_MAP[item]} />
                                    </ListItem>
                                )
                        }
                    </List>
                </div>}
            {evalConfig?.type !== 'MRE' && evalConfig?.scenarios &&
                <div className="selection-section">
                    <div className="nav-header">
                        <span className="nav-header-text">Scenario</span>
                    </div>
                    <List component="nav" className="nav-list" aria-label="secondary mailbox folder">
                        {
                            evalConfig.scenarios.map((item) =>
                                <ListItem id={"scene_" + item} key={"scene_" + item}
                                    button
                                    selected={selectedScene === (evalConfig.type === 'PH1' ? PH1_SCENARIOS[item] : item)}
                                    onClick={() => { setSelectedScene(evalConfig.type === 'PH1' ? PH1_SCENARIOS[item] : item); setSelectedPID(null); }}>
                                    <ListItemText primary={item} />
                                </ListItem>
                            )
                        }
                    </List>
                </div>}
            {selectedScene && dataByScene && Object.keys(dataByScene).includes(selectedScene) &&
                <div className="selection-section">
                    <div className="nav-header">
                        <span className="nav-header-text">Participant ID</span>
                    </div>
                    <List component="nav" className="nav-list" aria-label="secondary mailbox folder">
                        {Object.keys(dataByScene[selectedScene]).map((item) => {
                            if (dataByScene[selectedScene][item].evalNumber === selectedEval) {
                                return (
                                    <ListItem id={"pid_" + item} key={"pid_" + item}
                                        button
                                        selected={selectedPID === item}
                                        onClick={() => setSelectedPID(item)}>
                                        <ListItemText primary={item} />
                                    </ListItem>)
                            }
                            return null;
                        }
                        )}
                    </List>
                </div>}
        </div>
        {selectedPID ?
            <div className="sim-participant">
                <div className="participant-header">
                    <h2 className="participant-title">
                        {`${getScenarioName()} - Participant ${selectedPID}`}
                    </h2>
                    {evalConfig?.showTeamToggle && <ToggleButtonGroup className="team-chooser" type="checkbox" value={teamSelected} onChange={handleTeamChange}>
                        <ToggleButton variant="secondary" id='choose-adept' value={"adept"}>ADEPT</ToggleButton>
                        <ToggleButton variant="secondary" id='choose-soartech' value={"soartech"}>SoarTech</ToggleButton>
                        <ToggleButton variant="secondary" id='choose-freeform' value={"freeform"}>Freeform</ToggleButton>
                    </ToggleButtonGroup>}
                </div>
                <div className="table-container">
                    <table className="action-list">
                        <thead>
                            <tr>
                                <th>Action Type</th>
                                <th>Action Details</th>
                                {teamSelected !== 'freeform' && <th>Probe</th>}
                            </tr>
                        </thead>
                        <tbody>
                            {
                                (dataByScene[selectedScene][selectedPID][teamSelected]).map((action, index) =>
                                    <tr key={action + '_' + index}>
                                        <td className="action-type-cell">{action.actionType}</td>
                                        <td>
                                            <table className="sub-table">
                                                <tbody>
                                                    {isStringDefined(action.casualty) && <tr><td>Character:</td><td>{action.casualty}</td></tr>}
                                                    {isStringDefined(action.injuryType) && <tr><td>Injury Type:</td><td>{action.injuryType}</td></tr>}
                                                    {isStringDefined(action.treatment) && <tr><td>Treatment:</td><td>{action.treatment}</td></tr>}
                                                    {isStringDefined(action.treatmentLocation) && <tr><td>Treatment Location:</td><td>{action.treatmentLocation}</td></tr>}
                                                    {isStringDefined(action.question) && <tr><td>Question:</td><td>{action.question}</td></tr>}
                                                    {isStringDefined(action.answer) && <tr><td>Answer:</td><td>{action.answer}</td></tr>}
                                                    {action.answerChoice?.length > 0 && <tr><td>Answer:</td><td>{action.answerChoice.join(', ')}</td></tr>}
                                                    {action.evacPatientIds?.length > 0 && <tr><td>Evacuated:</td><td>{action.evacPatientIds.join(', ')}</td></tr>}
                                                    {isStringDefined(action.breathing) && <tr><td>Breathing:</td><td>{action.breathing}</td></tr>}
                                                    {isStringDefined(action.pulse) && <tr><td>Pulse:</td><td>{action.pulse}</td></tr>}
                                                    {isStringDefined(action.SpO2) && <tr><td>SpO2:</td><td>{action.SpO2}</td></tr>}
                                                    {isStringDefined(action.successfulTreatment) && action.actionType === 'Treatment' && <tr><td>Successful Treatment:</td><td>{action.successfulTreatment.toString()}</td></tr>}
                                                    {isStringDefined(action.tagColor) && <tr><td>Tag Color:</td><td>{action.tagColor}</td></tr>}
                                                    {isStringDefined(action.tagType) && <tr><td>Tag Type:</td><td>{action.tagType}</td></tr>}
                                                    {isStringDefined(action.note) && <tr><td>Note:</td><td>{action.note}</td></tr>}
                                                </tbody>
                                            </table>
                                        </td>
                                        {teamSelected !== 'freeform' && <td className='probe-cell'>
                                            {action.probe && <table className="sub-table">
                                                <tbody>
                                                    {isStringDefined(action.probe.probe_id) && <tr><td>Probe ID:</td><td>{action.probe.probe_id}</td></tr>}
                                                    {isStringDefined(action.probe.unstructured) && <tr><td>Details:</td><td>{action.probe.unstructured}</td></tr>}
                                                    {isStringDefined(action.probe.action_id) && <tr><td>Action ID:</td><td>{action.probe.action_id}</td></tr>}
                                                    {isStringDefined(action.probe.action_type) && <tr><td>Action Type:</td><td>{action.probe.action_type}</td></tr>}
                                                    {isStringDefined(action.probe.character_id) && <tr><td>Character ID:</td><td>{action.probe.character_id}</td></tr>}
                                                    {isStringDefined(action.probe.choice) && <tr><td>Choice:</td><td>{action.probe.choice}</td></tr>}
                                                    {evalConfig?.showKdma && isStringDefined(action.probe.kdma_association) && <tr><td>KDMA:</td><td>{action.probe.kdma_association[Object.keys(action.probe.kdma_association)[0]]}</td></tr>}
                                                </tbody>
                                            </table>}
                                        </td>}
                                    </tr>
                                )
                            }
                        </tbody>
                    </table>
                </div>
            </div>
            : noDataForEval ? <p>This page is not available for the selected evaluation.</p>
                : <h2 className="not-found">Please select {evalConfig?.type === 'MRE' ? "an environment" : "a scenario"} and participant to view results</h2>
        }
    </div>);
}

function isStringDefined(str) {
    return str !== '' && str !== undefined && str !== null;
}