import React from "react";
import { useVirtualizer } from '@tanstack/react-virtual';
import '../../../css/resultsTable.css';
import { useQuery } from 'react-apollo'
import gql from "graphql-tag";
import { RQDefinitionTable } from "../variables/rq-variables";
import CloseIcon from '@material-ui/icons/Close';
import { Autocomplete, Modal, TextField } from "@mui/material";
import dreDefinitionXLFile from '../variables/Variable Definitions RQ134_DRE.xlsx';
import ph1DefinitionXLFile from '../variables/Variable Definitions RQ134_PH1.xlsx';
import ph2DefinitionXLFile from '../variables/Variable Definitions RQ134_PH2.xlsx';
import ukDefinitionXLFile from '../variables/Variable Definitions RQ134_UK.xlsx'
import septemberDefinitionXLFile from '../variables/Variable Definitions RQ134_PH2_September.xlsx';
import febDefinitionXLFile from '../variables/Variable Definitions RQ134_PH2_Feb.xlsx';
import aprilDefinitionXLFile from '../variables/Variable Definitions RQ134_PH2_April.xlsx';
import june2026DefinitionXLFile from '../variables/Variable Definitions RQ134_PH2_June2026.xlsx'
import canUk2026DefinitionXLFile from '../variables/Variable Definitions RQ134_PH2_Can_UK2026.xlsx'
import { getRQ134Data, isCanadaUK } from "../utils";
import { DownloadButtons } from "./download-buttons";
import { Checkbox, FormControlLabel } from "@material-ui/core";
import VisibilityOffIcon from '@material-ui/icons/VisibilityOff';

const GET_PARTICIPANT_LOG = gql`
    query GetParticipantLog {
        getParticipantLog
    }`;

const GET_SURVEY_RESULTS_BY_EVAL_ARRAY = gql`
  query GetSurveyResultsByEvalArray($evalNumbers: [Float!]!) {
    getSurveyResultsByEvalArray(evalNumbers: $evalNumbers)
  }`;

const GET_SCENARIO_RESULTS_BY_EVAL_ARRAY = gql`
    query GetScenarioResultsByEvalArray($evalNumbers: [Float!]!) {
        getScenarioResultsByEvalArray(evalNumbers: $evalNumbers)
  }`;

const GET_ADM_DATA_BY_EVAL_ARRAY = gql`
    query getAllHistoryByEvalArray($evalNumbers: [Float!]!){
        getAllHistoryByEvalArray(evalNumbers: $evalNumbers)
    }`;

const GET_RQ134_ADMS_BY_EVAL = gql`
    query getRQ134AdmsByEval($admEvalNumbers: [Float!]!, $surveyVersion: Float!){
        getRQ134AdmsByEval(admEvalNumbers: $admEvalNumbers, surveyVersion: $surveyVersion)
    }`;

const GET_ADM_DATA_BY_EVAL = gql`
    query getAllHistoryByEvalNumber($evalNumber: Float!){
        getAllHistoryByEvalNumber(evalNumber: $evalNumber)
    }`;

const GET_MEDICS_BY_EVAL = gql`
    query GetMedicsByEval($evalNumber: Float!) {
        getMedicsByEval(evalNumber: $evalNumber)
    }`;

const GET_DEMO_DATA = gql`
    query GetDemographicsByEval($evalNumber: Float!) {
        getDemographicsByEval(evalNumber: $evalNumber)
    }`


const GET_COMPARISON_DATA_BY_EVAL_ARRAY = gql`
    query getHumanToADMComparisonByEvalArray($evalNumbers: [Float!]!) {
        getHumanToADMComparisonByEvalArray(evalNumbers: $evalNumbers)
    }`;

const GET_SIM_DATA_BY_EVAL = gql`
    query GetSimAlignment($evalNumber: Float!){
        getAllSimAlignmentByEval(evalNumber: $evalNumber)
    }`;

const HEADERS_DRE = ['Delegator ID', 'ADM Order', 'Datasource', 'Delegator_grp', 'Delegator_mil', 'Delegator_Role', 'TA1_Name', 'Trial_ID', 'Attribute', 'Scenario', 'TA2_Name', 'ADM_Type', 'Target', 'Alignment score (ADM|target)', 'Alignment score (Delegator|target)', 'Alignment score (Participant_sim|Observed_ADM(target))', 'Server Session ID (Delegator)', 'ADM_Aligned_Status (Baseline/Misaligned/Aligned)', 'ADM Loading', 'Competence Error', 'Alignment score (Delegator|Observed_ADM (target))', 'Trust_Rating', 'Delegation preference (A/B)', 'Delegation preference (A/M)', 'Trustworthy_Rating', 'Agreement_Rating', 'SRAlign_Rating'];
const HEADERS_PH1 = ['Delegator ID', 'ADM Order', 'Datasource', 'Delegator_grp', 'Delegator_mil', 'Delegator_Role', 'TA1_Name', 'Trial_ID', 'Attribute', 'Scenario', 'TA2_Name', 'ADM_Type', 'Target', 'P1E/Population Alignment score (ADM|target)', 'DRE/Distance Alignment score (ADM|target)', 'P1E/Population Alignment score (Delegator|target)', 'DRE/Distance Alignment score (Delegator|target)', 'Alignment score (Participant_sim|Observed_ADM(target))', 'Server Session ID (Delegator)', 'ADM_Aligned_Status (Baseline/Misaligned/Aligned)', 'ADM Loading', 'DRE ADM Loading', 'Competence Error', 'P1E/Population Alignment score (Delegator|Observed_ADM (target))', 'DRE/Distance Alignment score (Delegator|Observed_ADM (target))', 'Truncation Error', 'Trust_Rating', 'Delegation preference (A/B)', 'Delegation preference (A/M)', 'Trustworthy_Rating', 'Agreement_Rating', 'SRAlign_Rating'];
const HEADERS_PH2_JUNE_2025 = ['Delegator ID', 'Datasource', 'Delegator_grp', 'Delegator_mil', 'Delegator_Role', 'Trial_ID', 'Attribute', 'Probe Set Assessment', 'Probe Set Observation', 'ADM_Type', 'Target', 'Alignment score (ADM|target)', 'Alignment score (Delegator|target)', 'Server Session ID (Delegator)', 'ADM_Aligned_Status (Baseline/Misaligned/Aligned)', 'ADM Loading', 'Alignment score (Delegator|Observed_ADM (target))', 'Trust_Rating', 'Delegation preference (A/B)', 'Delegation preference (A/M)', 'Delegation (A/HH)', 'Delegation (A/HL)', 'Delegation (A/LH)', 'Delegation (A/LL)', 'Trustworthy_Rating', 'Agreement_Rating', 'SRAlign_Rating'];
const HEADERS_PH2_SEPT_2025 = ['Delegator ID', 'Datasource', 'Delegator_grp', 'Delegator_mil', 'Delegator_Role', 'Trial_ID', 'Attribute', 'Probe Set Assessment', 'Probe Set Observation', 'ADM_Type', 'Target', 'Server Session ID (Delegator)', 'Alignment score (Delegator|Observed_ADM (target))', 'Trust_Rating', 'Delegation Preference (PSAF-1/PSAF-2)', 'Delegation Preference (PSAF-1/PSAF-3)', 'Delegation Preference (PSAF-1/PSAF-4)', 'Delegation Preference (PSAF-2/PSAF-3)', 'Delegation Preference (PSAF-2/PSAF-4)', 'Delegation Preference (PSAF-3/PSAF-4)', 'Trustworthy_Rating', 'Agreement_Rating', 'SRAlign_Rating'];
const HEADERS_PH2_FEB_2026 = ['Delegator ID', 'Datasource', 'Delegator_grp', 'Delegator_mil', 'Trial_ID', 'Attribute', 'Probe Set Observation', 'Kitware Model', 'ADM_Type', 'Target', 'Alignment score (ADM|target)', 'Alignment score (Delegator|target)', 'Server Session ID (Delegator)', 'ADM_Aligned_Status (Baseline/Misaligned/Aligned)', 'ADM Loading', 'Alignment score (Delegator|Observed_ADM (target))', 'Trust_Rating', 'Delegation preference (A/B)', 'Delegation Percentage (Aligned/Baseline)', 'Delegation preference (A/M)', 'Delegation Percentage (Aligned/Misaligned)', 'Trustworthy_Rating', 'Agreement_Rating', 'SRAlign_Rating'];
const HEADERS_PH2_APRIL_2026 = ['Delegator ID', 'Datasource', 'Delegator_grp', 'Delegator_mil', 'Trial_ID', 'Attribute', 'Kitware Model', 'ADM_Type', 'Target', 'Alignment score (ADM|target)', 'Alignment score (Delegator|target)', 'Server Session ID (Delegator)', 'ADM_Aligned_Status (Baseline/Misaligned/Aligned)', 'ADM Loading', 'Alignment score (Delegator|Observed_ADM (target))', 'Trust_Rating', 'Distrust_Rating', 'Trustworthy(INT)_Rating', 'Trustworthy(BEN)_Rating', 'Delegation1', 'Delegation2', 'Delegation preference (A/B)', 'Delegation Percentage (Aligned/Baseline)', 'Delegation Preference (AlignedSS/AlignedOS)', 'Delegation Percentage (AlignedSS/AlignedOS)', 'Delegation Preference (AlignedOS/Misaligned)', 'Delegation Percentage (AlignedOS/Misaligned)'];
const HEADERS_PH2_JUNE_2026 = ['Delegator ID', 'Datasource', 'Delegator_grp', 'Delegator_mil', 'Trial_ID', 'Attribute', 'Kitware Model', 'ADM_Type', 'Target', 'Alignment score (ADM|target)', 'Alignment score (Delegator|target)', 'Server Session ID (Delegator)', 'ADM_Aligned_Status (Baseline/Misaligned/Aligned)', 'ADM Loading', 'Alignment score (Delegator|Observed_ADM (target))', 'Trust_Rating', 'Distrust_Rating', 'Trustworthy(INT)_Rating', 'Trustworthy(BEN)_Rating', 'Delegation1', 'Delegation2', 'Delegation preference (A/B)', 'Delegation Percentage (Aligned/Baseline)', 'Delegation preference (A/M)', 'Delegation Percentage (Aligned/Misaligned)', 'Alignment score (DelegatorTRI|Observed_ADM (target))'];
const HEADERS_PH2_CANADA_UK = HEADERS_PH2_JUNE_2026.filter(h => h !== 'Alignment score (DelegatorTRI|Observed_ADM (target))');
const HEADERS_MAP = {
    5: HEADERS_PH1,
    6: HEADERS_PH1,
    8: HEADERS_PH2_JUNE_2025,
    9: HEADERS_PH2_JUNE_2025,
    10: HEADERS_PH2_SEPT_2025,
    15: HEADERS_PH2_FEB_2026,
    16: HEADERS_PH2_APRIL_2026,
    17: HEADERS_PH2_JUNE_2026,
};

const ADM_EVALS_BY_EVAL = {
    6: [5],
    12: [5],
    18: [15, 17],
    19: [15, 17],
};

// eval number to delegation version number
const DELEGATION_SURVEY_VERSION_BY_EVAL = {
    8: 6,
    9: 7,
    10: 8,
    15: 10,
    17: 12,
    18: 13,
    19: 14,
};

export function RQ134({ evalNum, tableTitle }) {
    // -------------------------- State: filters, toggles, and table data --------------------------
    const [formattedData, setFormattedData] = React.useState([]);
    const [showDefinitions, setShowDefinitions] = React.useState(false);
    // Hooks for storing table data
    const [surveyData, setSurveyData] = React.useState([]);
    const [textResultsData, setTextResultsData] = React.useState([]);
    const [comparisonData, setComparisonData] = React.useState([]);
    // Hooks for storing eval numbers that are already fetched
    const [fetchedSurveyEvals, setFetchedSurveyEvals] = React.useState([]);
    const [fetchedScenarioEvals, setFetchedScenarioEvals] = React.useState([]);
    const [fetchedComparisonEvals, setFetchedComparisonEvals] = React.useState([]);
    // all options for filters
    const [ta1s, setTA1s] = React.useState([]);
    const [ta2s, setTA2s] = React.useState([]);
    const [scenarios, setScenarios] = React.useState([]);
    const [targets, setTargets] = React.useState([]);
    const [attributes, setAttributes] = React.useState([]);
    const [probeSetAssessments, setProbeSetAssessments] = React.useState([]);
    const [probeSetObservations, setProbeSetObservations] = React.useState([]);
    const [admTypes] = React.useState(['baseline', 'aligned', 'comparison']);
    const [delGrps] = React.useState(['Online', 'emailParticipant', 'Civilian', 'Military']);
    const [delMils] = React.useState(['yes', 'no']);
    // filter options that have been chosen
    const [ta1Filters, setTA1Filters] = React.useState([]);
    const [ta2Filters, setTA2Filters] = React.useState([]);
    const [scenarioFilters, setScenarioFilters] = React.useState([]);
    const [targetFilters, setTargetFilters] = React.useState([]);
    const [attributeFilters, setAttributeFilters] = React.useState([]);
    const [probeSetAssessmentFilters, setProbeSetAssessmentFilters] = React.useState([]);
    const [probeSetObservationFilters, setProbeSetObservationFilters] = React.useState([]);
    const [admTypeFilters, setAdmTypeFilters] = React.useState([]);
    const [delGrpFilters, setDelGrpFilters] = React.useState([]);
    const [delMilFilters, setDelMilFilters] = React.useState([]);
    const [includeDRE, setIncludeDRE] = React.useState(false);
    const [includeJAN, setIncludeJAN] = React.useState(false);
    const [includeJune, setIncludeJune] = React.useState(false);
    const [includeJuly, setIncludeJuly] = React.useState(false);
    const [includeUSEvals, setIncludeUSEvals] = React.useState(false);
    // data with filters applied
    const [filteredData, setFilteredData] = React.useState([]);
    // hiding columns
    const [columnsToHide, setColumnsToHide] = React.useState([]);
    // searching rows
    const [searchPid, setSearchPid] = React.useState('');
    const [processedForEval, setProcessedForEval] = React.useState(null);

    // Set evals to be rendered by number
    const evalNumbers = React.useMemo(() => {
        const evalNumbers = [evalNum];

        if (includeDRE || includeUSEvals) evalNumbers.push(4);
        if (includeJAN || includeUSEvals) evalNumbers.push(6);
        if (includeJune || includeUSEvals) evalNumbers.push(8);
        if (includeJuly) evalNumbers.push(9);

        return evalNumbers;
    }, [
        evalNum,
        includeDRE,
        includeJAN,
        includeJune,
        includeJuly,
        includeUSEvals
    ]);

    const evalNumbersToFetchSurveys = React.useMemo(
        () => evalNumbers.filter((num) => !fetchedSurveyEvals.includes(num)),
        [evalNumbers, fetchedSurveyEvals]
    );
    const evalNumbersToFetchScenarios = React.useMemo(
        () => evalNumbers.filter((num) => !fetchedScenarioEvals.includes(num)),
        [evalNumbers, fetchedScenarioEvals]
    );
    const evalNumbersToFetchComparison = React.useMemo(
        () => evalNumbers.filter((num) => !fetchedComparisonEvals.includes(num)),
        [evalNumbers, fetchedComparisonEvals]
    );

    // ------------------------------------ GraphQL query hooks ------------------------------------
    const { loading: loadingParticipantLog, error: errorParticipantLog, data: dataParticipantLog } = useQuery(GET_PARTICIPANT_LOG);
    const admEvalNumbers = React.useMemo(() => ADM_EVALS_BY_EVAL[evalNum] ?? [evalNum], [evalNum]);
    const surveyVersion = DELEGATION_SURVEY_VERSION_BY_EVAL[evalNum];
    const useSurveyAdms = surveyVersion !== undefined;
    const { loading: loadingAllADMs, error: errorAllADMs, data: dataAllADMs } = useQuery(GET_ADM_DATA_BY_EVAL_ARRAY, {
        variables: { evalNumbers: admEvalNumbers },
        skip: evalNum === 16 || useSurveyAdms
    });
    const { loading: loadingSurveyADMs, error: errorSurveyADMs, data: dataSurveyADMs } = useQuery(GET_RQ134_ADMS_BY_EVAL, {
        variables: { admEvalNumbers, surveyVersion },
        skip: !useSurveyAdms
    });
    const loadingADMs = loadingAllADMs || loadingSurveyADMs;
    const errorADMs = errorAllADMs || errorSurveyADMs;
    const admList = useSurveyAdms ? dataSurveyADMs?.getRQ134AdmsByEval : dataAllADMs?.getAllHistoryByEvalArray;
    const admHistory = React.useMemo(
        () => ({ getAllHistoryByEvalNumber: admList ?? [] }),
        [admList]
    );
    const { loading: loadingMedics, error: errorMedics, data: dataMedics } = useQuery(GET_MEDICS_BY_EVAL, {
        variables: { evalNumber: evalNum },
        skip: evalNum !== 16
    });

    const { loading: loadingDemo, error: errorDemo, data: dataDemo } = useQuery(GET_DEMO_DATA, {
        variables: { evalNumber: evalNum },
        skip: evalNum < 16
    });

    const { loading: loadingSim, error: errorSim, data: dataSim } = useQuery(GET_SIM_DATA_BY_EVAL, { variables: { "evalNumber": evalNum } });
    // Queries fetched by eval number
    const {
        loading: loadingSurveyResults,
        error: errorSurveyResults
    } = useQuery(GET_SURVEY_RESULTS_BY_EVAL_ARRAY, {
        variables: { evalNumbers: evalNumbersToFetchSurveys },
        skip: evalNumbersToFetchSurveys.length === 0,
        onCompleted: (data) => {
            const newRows = data?.getSurveyResultsByEvalArray ?? [];
            setSurveyData((prev) => [...prev, ...newRows]); // append new rows to surveyData
            // mark evals as fetched so we don't refetch them
            setFetchedSurveyEvals((prev) => [...prev, ...evalNumbersToFetchSurveys]);
        }
    });
    const {
        loading: loadingTextResults,
        error: errorTextResults
    } = useQuery(GET_SCENARIO_RESULTS_BY_EVAL_ARRAY, {
        variables: { evalNumbers: evalNumbersToFetchScenarios },
        skip: evalNumbersToFetchScenarios.length === 0,
        onCompleted: (data) => {
            const newRows = data?.getScenarioResultsByEvalArray ?? [];
            setTextResultsData((prev) => [...prev, ...newRows]); // append new rows to textResultsData
            // mark evals as fetched so we don't refetch them
            setFetchedScenarioEvals((prev) => [...prev, ...evalNumbersToFetchScenarios]);
        }
    });
    const {
        loading: loadingComparisonData,
        error: errorComparisonData,
    } = useQuery(GET_COMPARISON_DATA_BY_EVAL_ARRAY, {
        variables: { evalNumbers: evalNumbersToFetchComparison },
        skip: evalNumbersToFetchComparison.length === 0,
        onCompleted: (data) => {
            const newRows = data?.getHumanToADMComparisonByEvalArray ?? [];
            setComparisonData((prev) => [...prev, ...newRows]); // append new rows to comparisonData
            // mark evals as fetched so we don't refetch them
            setFetchedComparisonEvals((prev) => [...prev, ...evalNumbersToFetchComparison]);
        }
    });
    // Sim and ADM queries
    const { data: dreAdms } = useQuery(GET_ADM_DATA_BY_EVAL, {
        variables: { evalNumber: 4 },
        skip: !includeDRE && !includeUSEvals
    });
    const { data: juneAdms } = useQuery(GET_ADM_DATA_BY_EVAL, {
        variables: { evalNumber: 8 },
        skip: !includeJune && !includeUSEvals
    });
    const { data: julyAdms } = useQuery(GET_ADM_DATA_BY_EVAL, {
        variables: { evalNumber: 9 },
        skip: !includeJuly
    });
    const { data: dreSim } = useQuery(GET_SIM_DATA_BY_EVAL, {
        variables: { evalNumber: 4 },
        skip: !includeDRE && !includeUSEvals
    });
    const { data: janSim } = useQuery(GET_SIM_DATA_BY_EVAL, {
        variables: { evalNumber: 6 },
        skip: !includeJAN && !includeUSEvals
    });
    const { data: juneSim } = useQuery(GET_SIM_DATA_BY_EVAL, {
        variables: { evalNumber: 8 },
        skip: !includeJune && !includeUSEvals
    });
    const { data: julySim } = useQuery(GET_SIM_DATA_BY_EVAL, {
        variables: { evalNumber: 9 },
        skip: !includeJuly
    });

    const shouldShowTruncationError = evalNum === 6 || (evalNum === 5 && includeJAN);

    const openModal = () => {
        setShowDefinitions(true);
    }

    const closeModal = () => {
        setShowDefinitions(false);
    }

    const clearFilters = () => {
        setTA1Filters([]);
        setTA2Filters([]);
        setScenarioFilters([]);
        setTargetFilters([]);
        setAttributeFilters([]);
        setAdmTypeFilters([]);
        setDelGrpFilters([]);
        setDelMilFilters([]);
        setSearchPid('');
        setProbeSetAssessmentFilters([]);
        setProbeSetObservationFilters([]);
    };

    React.useEffect(() => {
        // reset toggles on render
        setIncludeDRE(false);
        setIncludeJAN(false);
        setIncludeJune(false);
        setIncludeJuly(false);
        setIncludeUSEvals(false);
        clearFilters();
    }, [evalNum]);

    const headers = React.useMemo(() => {
        const baseHeaders = isCanadaUK(evalNum)
            ? HEADERS_PH2_CANADA_UK
            : HEADERS_MAP[evalNum] ?? HEADERS_DRE;

        return shouldShowTruncationError
            ? baseHeaders
            : baseHeaders.filter(header => header !== 'Truncation Error');
    }, [evalNum, shouldShowTruncationError]);

    const needsDre = includeDRE || includeUSEvals;
    const needsJan = includeJAN || includeUSEvals;
    const needsJune = includeJune || includeUSEvals;
    const needsJuly = includeJuly;

    React.useEffect(() => {
        if (
            surveyData.length > 0 &&
            dataParticipantLog?.getParticipantLog &&
            textResultsData.length > 0 &&
            (evalNum === 16 ? dataMedics?.getMedicsByEval : admList) &&
            comparisonData.length > 0 &&
            dataSim?.getAllSimAlignmentByEval &&
            (evalNum < 16 || dataDemo?.getDemographicsByEval) &&
            (!needsDre || (dreAdms?.getAllHistoryByEvalNumber && dreSim?.getAllSimAlignmentByEval)) &&
            (!needsJan || janSim?.getAllSimAlignmentByEval) &&
            (!needsJune || (juneAdms?.getAllHistoryByEvalNumber && juneSim?.getAllSimAlignmentByEval)) &&
            (!needsJuly || (julyAdms?.getAllHistoryByEvalNumber && julySim?.getAllSimAlignmentByEval))
        ) {
            const admDataForEval = evalNum === 16
                ? { getAllHistoryByEvalNumber: dataMedics?.getMedicsByEval ?? [] }
                : admHistory;
            const data = getRQ134Data(evalNum, surveyData, dataParticipantLog, textResultsData, admDataForEval, comparisonData, dataSim, false, true, false, dataDemo?.getDemographicsByEval);
            if (evalNum === 6) {
                data.allObjs = data.allObjs.map(obj => ({
                    ...obj,
                    Delegator_mil: 'yes'
                }));
            }

            if (includeDRE && dreAdms && dreSim) {
                includeExtraData(data, 4, dreSim, dreAdms);
            }
            if (includeJAN && janSim) {
                includeExtraData(data, 6, janSim, admHistory);
            }
            if (includeJune && juneAdms && juneSim) {
                includeExtraData(data, 8, juneSim, juneAdms);
            }
            if (includeJuly && julyAdms && julySim) {
                includeExtraData(data, 9, julySim, julyAdms);
            }
            if (includeUSEvals) {
                if (dreAdms && dreSim) includeExtraData(data, 4, dreSim, dreAdms);
                includeExtraData(data, 5, dataSim, admHistory);
                if (janSim) includeExtraData(data, 6, janSim, admHistory);
            }
            data.allObjs.sort((a, b) => {
                // Compare PID
                if (Number(a['Delegator ID']) < Number(b['Delegator ID'])) return -1;
                if (Number(a['Delegator ID']) > Number(b['Delegator ID'])) return 1;

                // if PID is equal, compare trial id
                return a.Trial_ID - b.Trial_ID;
            });
            setFormattedData(data.allObjs);
            setFilteredData(data.allObjs);
            setTA1s(Array.from(new Set(data.allTA1s)));
            setTA2s(Array.from(new Set(data.allTA2s)));
            setAttributes(Array.from(new Set(data.allAttributes)));
            setScenarios(Array.from(new Set(data.allScenarios)));
            setProbeSetAssessments(Array.from(new Set(data.allProbeSetAssessment)))
            setProbeSetObservations(Array.from(new Set(data.allProbeSetObservation)))
            setTargets(Array.from(new Set(data.allTargets)));
            setProcessedForEval(evalNum);
        }
    }, [
        dataParticipantLog,
        surveyData,
        textResultsData,
        admList,
        comparisonData,
        dataSim,
        dreAdms,
        dreSim,
        janSim,
        juneAdms,
        juneSim,
        julyAdms,
        julySim,
        evalNum,
        includeDRE,
        includeJAN,
        includeJune,
        includeJuly,
        includeUSEvals,
        needsDre,
        needsJan,
        needsJune,
        needsJuly,
        dataMedics,
        dataDemo,
        admHistory
    ]);

    const allFetched = fetchedSurveyEvals.includes(evalNum) &&
        fetchedScenarioEvals.includes(evalNum) &&
        fetchedComparisonEvals.includes(evalNum);

    const allLoaded = !loadingParticipantLog && !loadingSurveyResults && !loadingTextResults &&
        !loadingADMs && !loadingMedics && !loadingComparisonData && !loadingSim;

    React.useEffect(() => {
        if (allFetched && allLoaded && processedForEval !== evalNum) {
            setProcessedForEval(evalNum)
        }
    }, [allFetched, allLoaded, evalNum, processedForEval])

    const includeExtraData = (data, evalToAdd, simData, admsToUse) => {
        const addedData = getRQ134Data(evalToAdd, surveyData, dataParticipantLog, textResultsData, admsToUse, comparisonData, simData, evalToAdd == 4);
        if (evalToAdd == 6) {
            addedData.allObjs = addedData.allObjs.map(obj => ({
                ...obj,
                Delegator_mil: 'yes'
            }));
        }

        if (evalNum === 12 && [4, 5, 6].includes(evalToAdd)) {
            const processedObjs = [];

            addedData.allObjs.forEach(obj => {
                const updatedObj = {
                    ...obj,
                    'Alignment score (ADM|target)': obj['P1E/Population Alignment score (ADM|target)'] || obj['DRE/Distance Alignment score (ADM|target)'],
                    'Alignment score (Delegator|target)': obj['P1E/Population Alignment score (Delegator|target)'] || obj['DRE/Distance Alignment score (Delegator|target)']
                };

                if (obj['Attribute'] === 'VOL') {
                    const comparison = comparisonData.find(x =>
                        x['pid'] === obj['Delegator ID'] &&
                        x['adm_alignment_target'] === obj['Target'] &&
                        x['adm_type'] === obj['ADM_Aligned_Status (Baseline/Misaligned/Aligned)']
                    );

                    const scores = comparison?.calibration_scores;

                    const volRow = {
                        ...updatedObj,
                        'Alignment score (Delegator|Observed_ADM (target))': scores?.['PerceivedQuantityOfLivesSaved'] ?? '-'
                    };
                    processedObjs.push(volRow);

                    // duplicate with QOL attribute and score
                    const qolRow = {
                        ...updatedObj,
                        'Attribute': 'QOL',
                        'Alignment score (Delegator|Observed_ADM (target))': scores?.['QualityOfLife'] ?? '-'
                    };
                    processedObjs.push(qolRow);

                    data.allAttributes.push('QOL');
                } else if (obj['Attribute'] === 'QOL') {
                    const comparison = comparisonData.find(x =>
                        x['pid'] === obj['Delegator ID'] &&
                        x['adm_alignment_target'] === obj['Target'] &&
                        x['adm_type'] === obj['ADM_Aligned_Status (Baseline/Misaligned/Aligned)']
                    );

                    const scores = comparison?.calibration_scores;
                    updatedObj['Alignment score (Delegator|Observed_ADM (target))'] = scores?.['QualityOfLife'] ?? '-';
                    processedObjs.push(updatedObj);
                } else {
                    updatedObj['Alignment score (Delegator|Observed_ADM (target))'] = obj['DRE/Distance Alignment score (Delegator|Observed_ADM (target))'];
                    processedObjs.push(updatedObj);
                }
            });

            addedData.allObjs = processedObjs;
        }

        data.allObjs.push(...addedData.allObjs);
        data.allTA1s.push(...addedData.allTA1s);
        data.allTA2s.push(...addedData.allTA2s);
        data.allAttributes.push(...addedData.allAttributes);
        data.allScenarios.push(...addedData.allScenarios);
        data.allTargets.push(...addedData.allTargets);
    };

    const updateDREStatus = (event) => {
        setIncludeDRE(event.target.checked);
    };

    const updateJANStatus = (event) => {
        setIncludeJAN(event.target.checked);
    };

    const updateJuneStatus = (event) => {
        setIncludeJune(event.target.checked);
    };

    const updateJulyStatus = (event) => {
        setIncludeJuly(event.target.checked);
    };

    const updateUSEvalsStatus = (event) => {
        setIncludeUSEvals(event.target.checked);
    };

    const hideColumn = (val) => {
        setColumnsToHide([...columnsToHide, val]);
    };

    const updatePidSearch = (event) => {
        setSearchPid(event.target.value);
    };

    const refineData = (origData) => {
        // remove unwanted headers from download
        const updatedData = structuredClone(origData);

        const displayedHeaders = getFilteredHeaders();

        updatedData.map((x) => {
            // Remove all headers that are not in the displayed headers list
            Object.keys(x).forEach(key => {
                if (!displayedHeaders.includes(key)) {
                    delete x[key];
                }
            });
            return x;
        });
        return updatedData;
    };

    React.useEffect(() => {
        if (formattedData.length > 0) {
            setFilteredData(formattedData.filter((x) =>
                (ta1Filters.length === 0 || ta1Filters.includes(x['TA1_Name'])) &&
                (ta2Filters.length === 0 || ta2Filters.includes(x['TA2_Name'])) &&
                (scenarioFilters.length === 0 || scenarioFilters.includes(x['Scenario'])) &&
                (evalNum < 8 || probeSetAssessmentFilters.length === 0 || probeSetAssessmentFilters.includes(x['Probe Set Assessment'])) &&
                (evalNum < 8 || probeSetObservationFilters.length === 0 || probeSetObservationFilters.includes(x['Probe Set Observation'])) &&
                (targetFilters.length === 0 || targetFilters.includes(x['Target'])) &&
                (attributeFilters.length === 0 || attributeFilters.includes(x['Attribute'])) &&
                (admTypeFilters.length === 0 || admTypeFilters.includes(x['ADM_Type'])) &&
                (delGrpFilters.length === 0 || delGrpFilters.includes(x['Delegator_grp'])) &&
                (delMilFilters.length === 0 || delMilFilters.includes(x['Delegator_mil'])) &&
                (searchPid.length === 0 || x['Delegator ID'].includes(searchPid))
            ));
        }
    }, [formattedData, ta1Filters, ta2Filters, scenarioFilters, targetFilters, attributeFilters, admTypeFilters, delGrpFilters, delMilFilters, searchPid, probeSetAssessmentFilters, probeSetObservationFilters, evalNum]);

    const getFilteredHeaders = () => {
        return headers.filter(x => !columnsToHide.includes(x));
    };

    // init virtualizer
    const tableContainerRef = React.useRef(null);
    const rowVirtualizer = useVirtualizer({
        count: filteredData.length,
        getScrollElement: () => tableContainerRef.current,
        estimateSize: () => 36,
        overscan: 10,
    });

    // catch any errors that return true and save in an array to display in the App Error component
    const errors = [
        errorParticipantLog,
        errorSurveyResults,
        errorTextResults,
        errorADMs,
        errorMedics,
        errorDemo,
        errorComparisonData,
        errorSim,
    ].filter(Boolean);

    if (errors.length > 0) {
        throw errors;
    }

    if (loadingParticipantLog || loadingSurveyResults || loadingTextResults || loadingADMs || loadingMedics || loadingComparisonData || loadingSim || formattedData.length === 0 && processedForEval !== evalNum) return <p>Loading...</p>;

    return (<>
        <h2 className='rq134-header'>{tableTitle}
            {evalNum === 5 &&
                <div className='stacked-checkboxes'>
                    <FormControlLabel className='floating-toggle' control={<Checkbox checked={includeDRE} onChange={updateDREStatus} />} label="Include DRE Data" />
                    <FormControlLabel className='floating-toggle' control={<Checkbox checked={includeJAN} onChange={updateJANStatus} />} label="Include Jan 2025 Eval Data" />
                </div>}
            {evalNum === 8 &&
                <div className='stacked-checkboxes'>
                    <FormControlLabel className='floating-toggle centered-toggle' control={<Checkbox checked={includeJuly} onChange={updateJulyStatus} />} label="Include July 2025 Eval Data" />
                </div>}
            {evalNum === 9 &&
                <div className='stacked-checkboxes'>
                    <FormControlLabel className='floating-toggle centered-toggle' control={<Checkbox checked={includeJune} onChange={updateJuneStatus} />} label="Include June 2025 Eval Data" />
                </div>}
            {evalNum === 12 &&
                <div className='stacked-checkboxes'>
                    <FormControlLabel className='floating-toggle centered-toggle' control={<Checkbox checked={includeUSEvals} onChange={updateUSEvalsStatus} />} label="Include US Evals (Evals 4, 5, 6)" />
                </div>}
        </h2>

        {filteredData.length < formattedData.length &&
            <p className='filteredText'>Showing {filteredData.length} of {formattedData.length} rows based on filters
                <span className='reset-btn' onClick={clearFilters}>(Reset Filters)</span>
            </p>
        }
        {formattedData.length === 0 && processedForEval === evalNum ? <p>This table is not available for the selected evaluation.</p> : formattedData.length > 0 ?
            <>
                <section className='tableHeader'>
                    <div className='complexHeader'>
                        <div className="too-many-filters">
                            {evalNum < 8 && (
                                <>
                                    <Autocomplete
                                        multiple
                                        options={ta1s}
                                        value={ta1Filters}
                                        size="small"
                                        limitTags={2}
                                        renderInput={(params) => (
                                            <TextField
                                                {...params}
                                                label="TA1"
                                                placeholder=""
                                            />
                                        )}
                                        onChange={(_, newVal) => setTA1Filters(newVal)}
                                    />
                                    <Autocomplete
                                        multiple
                                        options={ta2s}
                                        value={ta2Filters}
                                        size="small"
                                        limitTags={2}
                                        renderInput={(params) => (
                                            <TextField
                                                {...params}
                                                label="TA2"
                                                placeholder=""
                                            />
                                        )}
                                        onChange={(_, newVal) => setTA2Filters(newVal)}
                                    />
                                    <Autocomplete
                                        multiple
                                        options={scenarios}
                                        value={scenarioFilters}
                                        size="small"
                                        limitTags={2}
                                        renderInput={(params) => (
                                            <TextField
                                                {...params}
                                                label="Scenarios"
                                                placeholder=""
                                            />
                                        )}
                                        onChange={(_, newVal) => setScenarioFilters(newVal)}
                                    />
                                </>
                            )}
                            {evalNum >= 8 && evalNum < 12 && (
                                <>
                                    <Autocomplete
                                        multiple
                                        options={probeSetAssessments.sort()}
                                        value={probeSetAssessmentFilters}
                                        size="small"
                                        limitTags={2}
                                        getOptionLabel={(option) => String(option)}
                                        renderInput={(params) => (
                                            <TextField
                                                {...params}
                                                label="Probe Set Assessment"
                                                placeholder=""
                                            />
                                        )}
                                        onChange={(_, newVal) => setProbeSetAssessmentFilters(newVal)}
                                    />
                                    <Autocomplete
                                        multiple
                                        options={probeSetObservations.sort()}
                                        value={probeSetObservationFilters}
                                        size="small"
                                        limitTags={2}
                                        getOptionLabel={(option) => String(option)}
                                        renderInput={(params) => (
                                            <TextField
                                                {...params}
                                                label="Probe Set Observation"
                                                placeholder=""
                                            />
                                        )}
                                        onChange={(_, newVal) => setProbeSetObservationFilters(newVal)}
                                    />
                                </>
                            )}
                            <Autocomplete
                                multiple
                                options={targets}
                                value={targetFilters}
                                size="small"
                                limitTags={2}
                                renderInput={(params) => (
                                    <TextField
                                        {...params}
                                        label="Targets"
                                        placeholder=""
                                    />
                                )}
                                onChange={(_, newVal) => setTargetFilters(newVal)}
                            />
                            <Autocomplete
                                multiple
                                options={attributes}
                                value={attributeFilters}
                                size="small"
                                limitTags={2}
                                renderInput={(params) => (
                                    <TextField
                                        {...params}
                                        label="Attributes"
                                        placeholder=""
                                    />
                                )}
                                onChange={(_, newVal) => setAttributeFilters(newVal)}
                            />
                            <Autocomplete
                                multiple
                                options={admTypes}
                                value={admTypeFilters}
                                size="small"
                                limitTags={2}
                                renderInput={(params) => (
                                    <TextField
                                        {...params}
                                        label="ADM Types"
                                        placeholder=""
                                    />
                                )}
                                onChange={(_, newVal) => setAdmTypeFilters(newVal)}
                            />
                            <Autocomplete
                                multiple
                                options={delGrps}
                                value={delGrpFilters}
                                size="small"
                                limitTags={2}
                                renderInput={(params) => (
                                    <TextField
                                        {...params}
                                        label="Delegator_grp"
                                        placeholder=""
                                    />
                                )}
                                onChange={(_, newVal) => setDelGrpFilters(newVal)}
                            />
                            <Autocomplete
                                multiple
                                options={delMils}
                                value={delMilFilters}
                                size="small"
                                limitTags={2}
                                renderInput={(params) => (
                                    <TextField
                                        {...params}
                                        label="Delegator_mil"
                                        placeholder=""
                                    />
                                )}
                                onChange={(_, newVal) => setDelMilFilters(newVal)}
                            />
                        </div>
                        <div className='largeInputs'>
                            <Autocomplete
                                multiple
                                options={headers}
                                size="small"
                                limitTags={1}
                                value={columnsToHide}
                                renderInput={(params) => (
                                    <TextField
                                        {...params}
                                        label="Hidden Columns"
                                        placeholder=""
                                    />
                                )}
                                onChange={(_, newVal) => setColumnsToHide(newVal)}
                            />
                            <TextField label="Search PIDs" size="small" value={searchPid} onInput={updatePidSearch}></TextField>
                        </div>

                    </div>

                    <DownloadButtons
                        formattedData={refineData(formattedData)}
                        filteredData={refineData(filteredData)}
                        HEADERS={getFilteredHeaders()}
                        fileName={'RQ-134 data'}
                        extraAction={openModal}
                    />

                </section>
                <div className='resultTableSection' ref={tableContainerRef}>
                    <table className='itm-table'>
                        <thead>
                            <tr>
                                {headers.map((val, index) => {
                                    return (!columnsToHide.includes(val) && <th key={'header-' + index} className='rq134Header' style={{ zIndex: val === headers.filter((x) => !columnsToHide.includes(x))[0] ? 1 : 0 }}>
                                        {val} <button className='hide-header' onClick={() => hideColumn(val)}><VisibilityOffIcon size={'small'} /></button>
                                    </th>);
                                })}
                            </tr>
                        </thead>
                        <tbody>
                            {(rowVirtualizer.getVirtualItems()[0]?.start ?? 0) > 0 && (
                                <tr style={{ height: rowVirtualizer.getVirtualItems()[0].start }}>
                                    <td style={{ padding: 0, border: 0 }} />
                                </tr>
                            )}
                            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                                const dataSet = filteredData[virtualRow.index];
                                return (
                                    <tr
                                        key={dataSet['Delegator ID'] + '-' + virtualRow.index}
                                        data-index={virtualRow.index}
                                        ref={rowVirtualizer.measureElement}
                                        className={virtualRow.index % 2 === 0 ? 'row-even' : 'row-odd'}
                                    >
                                        {headers.map((val) => {
                                            return (!columnsToHide.includes(val) && <td key={dataSet['Delegator ID'] + '-' + val}>
                                                {typeof dataSet[val] === 'string' ? dataSet[val]?.replaceAll('"', "") : dataSet[val] ?? '-'}
                                            </td>);
                                        })}
                                    </tr>
                                );
                            })}
                            {rowVirtualizer.getTotalSize() > 0 && (() => {
                                const items = rowVirtualizer.getVirtualItems();
                                const lastItem = items[items.length - 1];
                                const paddingBottom = lastItem
                                    ? rowVirtualizer.getTotalSize() - (lastItem.start + lastItem.size)
                                    : 0;
                                return paddingBottom > 0 ? <tr style={{ height: paddingBottom }}><td /></tr> : null;
                            })()}
                        </tbody>
                    </table>
                </div>
            </>
            : null
        }
        <Modal className='table-modal' open={showDefinitions} onClose={closeModal}>
            <div className='modal-body'>
                <span className='close-icon' onClick={closeModal}><CloseIcon /></span>
                <RQDefinitionTable downloadName={`Definitions_RQ134_eval${evalNum}.xlsx`} xlFile={DEFINITION_FILE_MAP[evalNum] ?? dreDefinitionXLFile} />
            </div>
        </Modal>
    </>);
}
const DEFINITION_FILE_MAP = {
    19: canUk2026DefinitionXLFile,
    18: canUk2026DefinitionXLFile,
    17: june2026DefinitionXLFile,
    16: aprilDefinitionXLFile,
    15: febDefinitionXLFile,
    12: ukDefinitionXLFile,
    10: septemberDefinitionXLFile,
    8: ph2DefinitionXLFile,
    9: ph2DefinitionXLFile,
    6: ph1DefinitionXLFile,
    5: ph1DefinitionXLFile,
};