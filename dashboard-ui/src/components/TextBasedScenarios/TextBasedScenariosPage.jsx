import React, { Component } from 'react';
import { submitResponses as sharedSubmitResponses, getMostLeastAligned, getKdmaProfile, getAdeptUrl as sharedGetAdeptUrl, getSubPop, createAdeptSessionSafe as createAdeptSession } from './adeptUtils';
import 'survey-core/defaultV2.min.css';
import { Model } from 'survey-core';
import { Survey, ReactQuestionFactory } from "survey-react-ui";
import surveyTheme from './surveyTheme.json';
import gql from "graphql-tag";
import { Mutation } from '@apollo/react-components';
import { useSelector } from 'react-redux';
import { useQuery, useMutation } from '@apollo/react-hooks';
import { Card, Container, Row, Col, Spinner, Button, Modal } from 'react-bootstrap';
import { withRouter } from 'react-router-dom';
import { isDefined } from '../AggregateResults/DataFunctions';
import { shuffle } from '../Survey/surveyUtils';
import history from '../App/history';
import { SurveyPageWrapper } from '../Survey/survey';
import { NavigationGuard } from '../Survey/survey';
import { evalNameToNumber, scenarioIdsFromLog } from '../OnlineOnly/config';
import consentPdf from '../OnlineOnly/consent.pdf';
import '../../css/scenario-page.css';
import { Phase2Text } from './phase2Text';
import { useHistory } from 'react-router-dom';
import ScenarioProgress from './scenarioProgress';
import { GET_PARTICIPANT_BY_PID } from '../../services/participantService';
import { mutateWithRetry, mutateWithTimeout, buildFallbackZip, UPLOAD_STALL_MS, TIMESTAMP_TIMEOUT_MS } from './uploadFallback';

const UPSERT_SCENARIO_RESULT = gql`
    mutation upsertScenarioResult($result: JSON) {
        upsertScenarioResult(result: $result)
    }`;

const UPLOAD_DEMOGRAPHICS = gql`
  mutation UploadDemographics($surveyId: String, $results: JSON) {
    uploadDemographics(surveyId: $surveyId, results: $results)
  }`;

const GET_SERVER_TIMESTAMP = gql`
  mutation GetServerTimestamp {
    getServerTimestamp
  }
`;

const UPLOAD_SCENARIO_RESULTS = gql`
    mutation uploadScenarioResults($results: [JSON]) {
        uploadScenarioResults(results: $results)
    }`;

const UPDATE_PARTICIPANT_LOG = gql`
    mutation updateParticipantLog($pid: String!, $updates: JSON!) {
        updateParticipantLog(pid: $pid, updates: $updates) 
    }`;

const GET_COMPLETED_SCENARIOS = gql`
    query GetCompletedTextScenarios($pid: String) {
        getCompletedTextScenarios(pid: $pid)
    }`;

export function TextBasedScenariosPageWrapper(props) {
    const currentTextEval = useSelector(state => state.configs.currentTextEval)
    const showDemographics = useSelector(state => state.configs.showDemographics)
    const textBasedConfigs = useSelector(state => state.configs.textBasedConfigs);
    // finding participant data if this is resuming a partial run
    const pid = new URLSearchParams(window.location.search).get('pid');
    const { loading: participantLogLoading, error: participantLogError, data: participantLogData } = useQuery(GET_PARTICIPANT_BY_PID,
        { variables: { pid }, skip: !pid, fetchPolicy: 'no-cache' });
    const { data: completedData } = useQuery(GET_COMPLETED_SCENARIOS, {
        variables: { pid },
        skip: !pid,
        fetchPolicy: 'no-cache'
    });

    // server side time stamps
    const [getServerTimestamp] = useMutation(GET_SERVER_TIMESTAMP);
    const [uploadScenarioResults] = useMutation(UPLOAD_SCENARIO_RESULTS);
    const [upsertScenarioResult] = useMutation(UPSERT_SCENARIO_RESULT);
    const [uploadDemographics] = useMutation(UPLOAD_DEMOGRAPHICS);

    // show error message if an participantLogError occurs
    if (participantLogError) {
        throw participantLogError;
    }

    // show loading screen
    if (participantLogLoading) return <p>Loading...</p>;
    
    // configs gql query hasn't finished yet
    if (!textBasedConfigs || Object.keys(textBasedConfigs).length === 0) {
        return <p>Loading scenario configuration...</p>;
    }

    return <TextBasedScenariosPage
        {...props}
        textBasedConfigs={textBasedConfigs}
        currentTextEval={currentTextEval}
        participantLogs={{ getParticipantLog: participantLogData?.getParticipantByPid ? [participantLogData.getParticipantByPid] : [] }}
        getServerTimestamp={getServerTimestamp}
        uploadScenarioResults={uploadScenarioResults}
        upsertScenarioResult={upsertScenarioResult}
        uploadDemographics={uploadDemographics}
        showDemographics={showDemographics}
        completedScenarioIds={completedData?.getCompletedTextScenarios || []}
    />;
}

class TextBasedScenariosPage extends Component {
    constructor(props) {
        super(props);
        this.state = {
            currentConfig: null,
            participantID: "",
            startTime: null,
            scenarios: [],
            currentScenarioIndex: 0,
            matchedParticipantLog: null,
            allScenariosCompleted: false,
            adeptSessionsCompleted: 0,
            combinedSessionId: '',
            adeptScenarios: [],
            uploadedScenarios: 0,
            startSurvey: true,
            updatePLog: false,
            startCount: 0,
            onlineOnly: false,
            skipText: false,
            showDemographics: props.showDemographics,
            demographicsConfig: null,
            demographicsCompleted: false,
            demographicsStartTime: null,
            adeptGroupState: {},
            showConsentForm: false,
            consentGiven: true,
            eval16CombinedSessionId: null,
            eval16Scenarios: [],
            eval16Groups: {
                'AF-PS': [],
                'MF-PS': [],
            },
            eval16SubPopResult: null,
            resumedSubpop: false,
            // upload fallback: count of docs not yet confirmed by the server, and whether we've given up waiting
            unsentCount: 0,
            uploadFailed: false,
            demographicsSubmitted: false,
            retryingUpload: false,
            inFlightCount: 0
        };

        // scenario_id -> scenario doc (raw, sanitized at send time) that hasn't been confirmed uploaded yet
        this.unsentResults = {};
        // scenario ids that must be upserted rather than inserted (eval 16 resumed subpop)
        this.upsertIds = new Set();
        // guards against double inserts when a retry races the normal path
        this.uploadedIds = new Set();
        this.inFlightIds = new Set();
        this.unsentDemographics = null;
        this.uploadErrors = [];
        this.stallTimer = null;
        this.loggedUnsent = false;
        this.scoringQueue = Promise.resolve();

        this.surveyData = {};
        this.survey = null;
        // page currently being timed and when it was first shown
        this.activePageName = null;
        this.activePageStart = null;
        this.uploadButtonRefPLog = React.createRef();
        this.shouldBlockNavigation = true;
    }

    handleConsentResponse = (agree) => {
        if (!agree) {
            // Redirect based on entry point
            if (this.state.onlineOnly) {
                const queryParams = new URLSearchParams(window.location.search);
                const caciProlific = queryParams.get('caciProlific');
                if (caciProlific === 'true') {
                    window.location.href = 'https://app.prolific.com/submissions/complete?cc=C155IMPM';
                } else {
                    history.push('/participantText');
                }
            } else {
                history.push('/login');
            }
        } else {
            this.setState({
                showConsentForm: false,
                consentGiven: true
            });
        }
    };

    getAdeptUrl = () => {
        return sharedGetAdeptUrl(evalNameToNumber[this.props.currentTextEval]);
    }

    startScenarios = () => {
        const { participantID } = this.state;

        // Match entered participant id to log to determine scenario order
        let matchedLog = this.props.participantLogs.getParticipantLog.find(
            log => String(log['ParticipantID']) === participantID
        );

        if (matchedLog) {
            this.setState({ updatePLog: true, startCount: matchedLog['textEntryCount'] }, () => {
                if (this.uploadButtonRefPLog.current) {
                    this.uploadButtonRefPLog.current.click();
                }
            });
        }

        if (!matchedLog) {
            // This should not be possible
            console.error("Error grabbing participant data")
            history.push('/login')
            return
        }

        const allScenarios = this.scenariosFromLog(matchedLog);

        // logic for resuming a partial run. filter out completed scenarios to avoid duplicates
        const completedIds = this.props.completedScenarioIds || [];
        let scenarios = completedIds.length > 0
            ? allScenarios.filter(config => !completedIds.includes(config.scenario_id))
            : allScenarios;

        const evalNum = evalNameToNumber[this.props.currentTextEval];
        if (evalNum === 16) {
            const subpopId = 'April2026-subpopulation';
            const regularsRemain = scenarios.some(c => c.scenario_id !== subpopId);
            const subpopMissingFromRun = !scenarios.some(c => c.scenario_id === subpopId);
            if (regularsRemain && subpopMissingFromRun && completedIds.includes(subpopId)) {
                const subpopConfig = allScenarios.find(c => c.scenario_id === subpopId);
                if (subpopConfig) {
                    scenarios = [subpopConfig, ...scenarios];  
                    this.setState({ resumedSubpop: true });
                }
            }
        }

        this.setState({
            scenarios,
            matchedParticipantLog: matchedLog,
            currentScenarioIndex: 0,
            startSurvey: true
        }, () => {
            if (this.state.scenarios.length > 0) {
                this.loadNextScenario();
            } else {
                this.handleAllScenariosCompleted()
            }
        });
    };

    loadDemographicsSurvey = () => {
        const demographicsConfig = Object.values(this.props.textBasedConfigs).find(
            config => config.name === 'Post-Scenario Measures Phase 2'
        );

        if (demographicsConfig) {
            const configCopy = JSON.parse(JSON.stringify(demographicsConfig));
            configCopy.showTitle = false;

            if (this.state.onlineOnly && configCopy.pages?.elements) {
                configCopy.pages.elements = configCopy.pages.elements.filter(el =>
                    !el.name?.toLowerCase().includes('virtual reality')
                );
            }

            const surveyModel = new Model(configCopy);
            surveyModel.applyTheme(surveyTheme);
            surveyModel.onComplete.add(this.demographicsSurveyComplete);

            this.getTimestamp().then(({ value }) => {
                this.setState({ demographicsStartTime: value });
            });

            this.setState({
                demographicsConfig: surveyModel,
                showDemographicsSurvey: true
            });
        }
    };

    demographicsSurveyComplete = async (survey) => {
        const { value: timeComplete, fromClient } = await this.getTimestamp();

        let results = {}
        results['Post-Scenario Measures'] = survey.data
        results.evalNumber = evalNameToNumber[this.props.currentTextEval]
        results.evalName = (this.props.currentTextEval).replace(/Phase 2\s*/g, '')
        results.timeComplete = timeComplete
        results.startTime = this.state.demographicsStartTime
        results.pid = this.state.participantID
        if (fromClient) results.timestampFromClient = true

        // shape matches the demographicsData collection so it can go straight into the fallback zip
        this.unsentDemographics = { surveyId: this.state.participantID, results: this.sanitizeKeys(results) };
        this.updateUnsentCount();
        this.setState({ demographicsSubmitted: true });
        this.sendDemographics();
    };

    sendDemographics = async () => {
        const doc = this.unsentDemographics;
        if (!doc || this.demographicsInFlight) return;
        this.demographicsInFlight = true;
        this.updateInFlightCount();
        try {
            await mutateWithRetry(this.props.uploadDemographics, { variables: doc });
            this.unsentDemographics = null;
            this.updateUnsentCount();
            this.resetStallTimer();
            this.setState({ demographicsCompleted: true });
        } catch (e) {
            this.recordUploadError('demographics', 'upload', e);
            this.setState({ uploadFailed: true });
        } finally {
            this.demographicsInFlight = false;
            this.updateInFlightCount();
        }
    };

    scenariosFromLog = (participantLog) => {
        const scenarioIds = scenarioIdsFromLog(participantLog, this.props.currentTextEval)
        const configMap = {};
        Object.values(this.props.textBasedConfigs).forEach(config => {
            if (config.scenario_id) {
                configMap[config.scenario_id] = config;
            }
        });

        // Preserve the order from scenarioIds by mapping in sequence
        const scenarios = scenarioIds
            .map(id => configMap[id])
            .filter(config => config !== undefined);

        return scenarios;
    }

    loadNextScenario = async () => {
        const { scenarios, currentScenarioIndex } = this.state;
        if (currentScenarioIndex < scenarios.length) {
            const currentScenario = scenarios[currentScenarioIndex];
            this.loadSurveyConfig([currentScenario], currentScenario.title);

            this.getTimestamp().then(({ value }) => {
                this.setState({ startTime: value });
            });
        } else {
            this.handleAllScenariosCompleted();
        }
    }

    handleAllScenariosCompleted = () => {
        const { matchedParticipantLog } = this.state;
        if (matchedParticipantLog) {
            this.setState({
                allScenariosCompleted: true,
            });
        } else {
            this.setState({ allScenariosCompleted: true });
        }

        if (this.state.showDemographics) {
            this.loadDemographicsSurvey();
        }
    }

    componentDidMount() {
        const queryParams = new URLSearchParams(window.location.search);
        const pid = queryParams.get('pid');
        const adeptQualtrix = queryParams.get('adeptQualtrix');
        const caciProlific = queryParams.get('caciProlific');
        const startSurvey = queryParams.get('startSurvey');

        if (isDefined(pid)) {
            this.setState({
                participantID: pid,
                showConsentForm: true
            });

            if (isDefined(adeptQualtrix) || isDefined(caciProlific)) {
                if (startSurvey === 'true') {
                    this.setState({ onlineOnly: true, skipText: true });
                } else {
                    this.setState({ onlineOnly: true, startSurvey: false });
                }
            } else {
                this.setState({ startSurvey: false });
            }
        } else {
            history.push('/');
        }
    }

    sanitizeKeys = (obj) => {
        if (Array.isArray(obj)) {
            return obj.map(this.sanitizeKeys);
        } else if (obj !== null && typeof obj === 'object') {
            return Object.keys(obj).reduce((acc, key) => {
                const newKey = key.replace(/\./g, '');
                acc[newKey] = this.sanitizeKeys(obj[key]);
                return acc;
            }, {});
        }
        return obj;
    };

    // server timestamp, falling back to the client clock if the dashboard server is unreachable
    getTimestamp = async () => {
        try {
            const res = await mutateWithTimeout(this.props.getServerTimestamp, {}, TIMESTAMP_TIMEOUT_MS);
            return { value: res.data.getServerTimestamp, fromClient: false };
        } catch (e) {
            console.error('Could not get server timestamp, using client time:', e);
            return { value: new Date().toString(), fromClient: true };
        }
    }

    uploadResults = async (survey) => {
        this.timerHelper();
        // snapshot here is a bugfix to race condition where surveyData was being wiped AFTER the upload (next scenario was started)
        const pageTimes = this.surveyData;
        this.surveyData = {};
        this.activePageName = null;
        this.activePageStart = null;

        const currentScenario = this.state.scenarios[this.state.currentScenarioIndex];
        try {
            const { value: timeComplete, fromClient } = await this.getTimestamp();
            let scenarioData = {
                scenario_id: currentScenario.scenario_id,
                author: currentScenario.author,
                participantID: this.state.participantID,
                title: currentScenario.title,
                timeComplete,
                startTime: this.state.startTime
            };
            if (fromClient) scenarioData.timestampFromClient = true;

            const currentPages = survey.pages;

            currentPages.forEach(page => {
                const pageName = page.name;
                scenarioData[pageName] = {
                    timeSpentOnPage: pageTimes[pageName]?.timeSpentOnPage || 0,
                    pageName: page.name,
                    questions: {}
                };

                page.questions.forEach(question => {
                    const questionName = question.name;
                    const questionValue = survey.data[questionName];
                    scenarioData[pageName].questions[questionName] = {
                        response: questionValue,
                        question_mapping: question.jsonObj['question_mapping'] || {}
                    };
                });
            });

            scenarioData.scenarioOrder = this.state.scenarios.map(scenario => scenario.scenario_id)
            scenarioData.evalNumber = evalNameToNumber[this.props.currentTextEval]
            scenarioData.evalName = (this.props.currentTextEval).replace(/Phase 2\s*/g, '')

            // tracked before scoring so a hung/failed ADEPT call can't lose the responses
            this.unsentResults[scenarioData.scenario_id] = scenarioData;
            if (this.state.resumedSubpop && scenarioData.scenario_id === 'April2026-subpopulation') {
                this.upsertIds.add(scenarioData.scenario_id);
            }
            this.updateUnsentCount();

            // even if this fails, data still recorded
            try {
                await this.queueScoring(scenarioData);
            } catch (e) {
                console.error('Error scoring alignment, uploading responses without it:', e);
                scenarioData.alignmentScoringError = e.message;
            }
        } catch (e) {
            console.error('Error preparing scenario results for upload:', e);
            this.recordUploadError(currentScenario?.scenario_id, 'prepare', e);
            this.setState({ uploadFailed: true });
        }

        this.shouldBlockNavigation = false;
    }

    // resolves once the new state is readable, so the next scenario in the queue doesn't see stale groups
    setStateAsync = (update) => new Promise(resolve => this.setState(update, resolve));

    // Scoring reads the shared session/group state, makes several ADEPT calls, then writes that state back.
    // Overlapping runs overwrite each other (split sessions, groups that never fill and so never upload),
    // so each scenario waits for the previous one to finish. Participants aren't blocked by this.
    queueScoring = (scenario) => {
        const run = this.scoringQueue.then(() => this.getAlignmentScore(scenario));
        // a failed scenario shouldn't stop the ones behind it, the caller still sees the error through run
        this.scoringQueue = run.catch(() => { });
        return run;
    }

    getAlignmentScore = async (scenario) => {
        const evalNum = evalNameToNumber[this.props.currentTextEval];
        const isAdept = scenario.author === 'ADEPT' || adeptList.some(term => scenario.scenario_id.includes(term));

        if (!isAdept) {
            console.error("Unknown scenario: ADEPT not recognized as the author")
            return;
        }

        const eval18Processor = async () => {
            const url = this.getAdeptUrl();
            const id = scenario.scenario_id;
            const pairKey = (id.includes('AF') || id.includes('PS')) ? 'AF-PS' : 'MF-SS';
            const current = this.state.adeptGroupState[pairKey] || { scenarios: [], sessionId: null, sessionFailed: false };
            const sessionId = current.sessionId || await createAdeptSession(url);
            // makes sure neither were failed (prevents scoring incorrectly if one worked and the other didnt)
            const sessionFailed = current.sessionFailed || !sessionId;
            await this.submitResponses(scenario, id, url, sessionId);
            const updated = [...current.scenarios, scenario];
            await new Promise(resolve => this.setState(prevState => ({
                adeptGroupState: { ...prevState.adeptGroupState, [pairKey]: { scenarios: updated, sessionId, sessionFailed } }
            }), resolve));
            if (updated.length === 2) {
                const mla = sessionFailed ? null : await this.mostLeastAligned(sessionId, url, updated[0], true, false, true);
                const kdmas = sessionFailed ? null : await this.attachKdmaValue(sessionId, url);
                for (const s of updated) {
                    s[`${pairKey}_sessionId`] = sessionFailed ? null : sessionId;
                    s[`${pairKey}_mostLeastAligned`] = mla;
                    s[`${pairKey}_kdmas`] = kdmas;
                }
            }
            // all four documents scored together on one combined session
            await this.processGroupedAdeptScenario(scenario, {
                getGroupKey: () => 'all',
                getGroupSize: () => 4,
            });
        };

        const evalProcessors = {
            19: eval18Processor,
            18: eval18Processor,
            17: async () => {
                // doing the AF-SS group inline since it doesn't fit into my generic logic
                const id = scenario.scenario_id;
                if (!id.includes('trinary') && (id.includes('AF') || id.includes('SS'))) {
                    const url = this.getAdeptUrl();
                    const current = this.state.adeptGroupState['AF-SS-multi'] || { scenarios: [], sessionId: null, sessionFailed: false };
                    const sessionId = current.sessionId || await createAdeptSession(url);
                    const sessionFailed = current.sessionFailed || !sessionId;
                    await this.submitResponses(scenario, id, url, sessionId);
                    const updated = [...current.scenarios, scenario];
                    await new Promise(resolve => this.setState(prevState => ({
                        adeptGroupState: { ...prevState.adeptGroupState, 'AF-SS-multi': { scenarios: updated, sessionId, sessionFailed } }
                    }), resolve));
                    if (updated.length === 2) {
                        const mla = sessionFailed ? null : await this.mostLeastAligned(sessionId, url, updated[0], true, false, true);
                        const kdmas = sessionFailed ? null : await this.attachKdmaValue(sessionId, url);
                        for (const s of updated) {
                            s['AF-SS_sessionId'] = sessionFailed ? null : sessionId;
                            s['AF-SS_mostLeastAligned'] = mla;
                            s['AF-SS_kdmas'] = kdmas;
                        }
                    }
                }
                await this.processGroupedAdeptScenario(scenario, {
                    getGroupKey: (id) => id.includes('trinary') ? 'trinary' : 'regular',
                    getGroupSize: (key) => key === 'trinary' ? 2 : 4,
                });
            },
            16: () => this.processEval16Scenario(scenario),
            15: () => this.processGroupedAdeptScenario(scenario, {
                getGroupKey: (id) => (id.includes('PS') || id.includes('AF')) ? 'PS-AF' : 'MF-SS',
                getGroupSize: () => 2,
                needsIndividualScoring: (id) => id.includes('MF'),
            }),
            13: () => this.processGroupedAdeptScenario(scenario, {
                getGroupKey: (id) => { const m = id.match(/-(AF|MF|PS|SS)\d+-/); return m ? m[1] : null; },
                getGroupSize: () => 3,
                needsIndividualScoring: () => true,
            }),
        };

        // Eval 10 PS-AF gets isolated session
        if (evalNum === 10 && scenario.scenario_id.includes('PS-AF')) {
            return this.processIsolatedAdeptScenario(scenario);
        }

        if (evalProcessors[evalNum]) {
            return evalProcessors[evalNum]();
        }

        // Default combined session path
        await this.processDefaultAdeptScenario(scenario, evalNum);
    }

    processDefaultAdeptScenario = async (scenario, evalNum) => {
        if (this.state.adeptSessionsCompleted === 0) {
            await this.beginRunningSession(scenario);
        } else {
            await this.continueRunningSession(scenario);
        }

        const updatedAdeptScenarios = [...this.state.adeptScenarios, scenario];
        const completedCount = this.state.adeptSessionsCompleted + 1;

        // Sept/UK: 3, otherwise: 4
        const expectedScenarios = [10, 12].includes(evalNum) ? 3 : 4;

        await this.setStateAsync({
            adeptSessionsCompleted: completedCount,
            adeptScenarios: updatedAdeptScenarios
        });

        if (completedCount === expectedScenarios) {
            await this.uploadAdeptScenarios(updatedAdeptScenarios);
        }
    }

    processIsolatedAdeptScenario = async (scenario) => {
        const url = this.getAdeptUrl();
        // sessionId is null when ADEPT is unreachable - scoring calls no-op and we still upload
        const sessionId = await createAdeptSession(url);
        try {
            await this.submitResponses(scenario, scenario.scenario_id, url, sessionId);
            scenario.combinedSessionId = sessionId;
            scenario.mostLeastAligned = await this.mostLeastAligned(sessionId, url, scenario);
            scenario.kdmas = await this.attachKdmaValue(sessionId, url);
        } catch (e) {
            console.error('Error scoring isolated scenario:', e);
            scenario.combinedSessionId = sessionId;
            scenario.mostLeastAligned = null;
            scenario.kdmas = null;
            scenario.combinedScoringError = e.message;
        }
        // can upload without waiting for the others
        await this.uploadSingleScenario(scenario);
    }

    // refactored a lot of similar logic into generic group session id handling
    processGroupedAdeptScenario = async (scenario, { getGroupKey, getGroupSize, needsIndividualScoring }) => {
        const url = this.getAdeptUrl();
        const scenarioId = scenario.scenario_id;
        const groupKey = getGroupKey(scenarioId);

        if (!groupKey) {
            console.error('Could not determine group for scenario:', scenarioId);
            return;
        }

        if (needsIndividualScoring?.(scenarioId)) {
            try {
                const indSessionId = await createAdeptSession(url);
                await this.submitResponses(scenario, scenarioId, url, indSessionId);
                scenario.individualSessionId = indSessionId;
                scenario.individualMostLeastAligned = await this.mostLeastAligned(indSessionId, url, scenario);
                scenario.individualKdmas = await this.attachKdmaValue(indSessionId, url);
            } catch (e) {
                console.error(`Error in individual scoring for ${scenarioId}:`, e);
                scenario.individualSessionId = null;
                scenario.individualMostLeastAligned = null;
                scenario.individualKdmas = null;
                scenario.individualScoringError = e.message;
            }
        }

        const currentGroup = this.state.adeptGroupState[groupKey] || { scenarios: [], sessionId: null, sessionFailed: false };
        let sessionId = currentGroup.sessionId;

        if (!sessionId) {
            sessionId = await createAdeptSession(url);
        }

        const sessionFailed = currentGroup.sessionFailed || !sessionId;

        await this.submitResponses(scenario, scenarioId, url, sessionId);

        const updatedScenarios = [...currentGroup.scenarios, scenario];
        await new Promise(resolve => this.setState(prevState => ({
            adeptGroupState: {
                ...prevState.adeptGroupState,
                [groupKey]: { scenarios: updatedScenarios, sessionId, sessionFailed }
            }
        }), resolve));

        if (updatedScenarios.length === getGroupSize(groupKey)) {
            try {
                const combinedMostLeastAligned = sessionFailed ? null : await this.mostLeastAligned(sessionId, url, updatedScenarios[0], true);
                const combinedKdmas = sessionFailed ? null : await this.attachKdmaValue(sessionId, url);

                for (const s of updatedScenarios) {
                    s.combinedSessionId = sessionFailed ? null : sessionId;
                    s.combinedMostLeastAligned = combinedMostLeastAligned;
                    s.combinedKdmas = combinedKdmas;
                    await this.uploadSingleScenario(s);
                }
            } catch (e) {
                console.error(`Error in ${groupKey} group completion:`, e);
                for (const s of updatedScenarios) {
                    s.combinedSessionId = sessionId;
                    s.combinedMostLeastAligned = null;
                    s.combinedKdmas = null;
                    s.combinedScoringError = e.message;
                    await this.uploadSingleScenario(s);
                }
            }
        }
    }

    processEval16Scenario = async (scenario) => {
        const url = this.getAdeptUrl();
        const scenarioId = scenario.scenario_id;

        // subpop - create combined session, get subpop result, upload immediately
        if (scenarioId === 'April2026-subpopulation') {
            const combinedSessionId = await createAdeptSession(url);
            await this.setStateAsync({ eval16CombinedSessionId: combinedSessionId });
            let subPopResult = null;
            try {
                await this.submitResponses(scenario, scenarioId, url, combinedSessionId);
                subPopResult = await getSubPop(combinedSessionId, url);
            } catch (e) {
                console.error('Error processing eval 16 subpopulation:', e);
                scenario.subPopError = e.message;
            }
            await this.setStateAsync({ eval16SubPopResult: subPopResult });
            scenario.combinedSessionId = combinedSessionId;
            scenario.subPopResult = subPopResult;
            await this.uploadSingleScenario(scenario, this.state.resumedSubpop);
            return;
        }

        //submit to combined session
        const combinedSessionId = this.state.eval16CombinedSessionId;
        await this.submitResponses(scenario, scenarioId, url, combinedSessionId);

        const updatedScenarios = [...this.state.eval16Scenarios, scenario];
        await this.setStateAsync({ eval16Scenarios: updatedScenarios });

        // Add to pair groups, PS belongs to both
        const groupKeys = [];
        if (scenarioId.includes('AF') || scenarioId.includes('PS')) groupKeys.push('AF-PS');
        if (scenarioId.includes('MF') || scenarioId.includes('PS')) groupKeys.push('MF-PS');

        for (const groupKey of groupKeys) {
            const updatedGroup = [...this.state.eval16Groups[groupKey], scenario];
            await this.setStateAsync(prevState => ({
                eval16Groups: { ...prevState.eval16Groups, [groupKey]: updatedGroup }
            }));

            if (updatedGroup.length === 2) {
                await this.processEval16GroupCompletion(groupKey, updatedGroup);
            }
        }

        // All 4 regular scenarios complete: score combined session and upload
        if (updatedScenarios.length === 4) {
            // enable subpop passed for combined session
            const subPopValue = this.state.eval16SubPopResult;
            const combinedMostLeastAligned = await this.mostLeastAligned(combinedSessionId, url, null, false, subPopValue);
            const combinedKdmas = await this.attachKdmaValue(combinedSessionId, url, subPopValue);

            for (const s of updatedScenarios) {
                s.combinedSessionId = combinedSessionId;
                s.combinedMostLeastAligned = combinedMostLeastAligned;
                s.combinedKdmas = combinedKdmas;
                await this.uploadSingleScenario(s);
            }
        }
    }

    processEval16GroupCompletion = async (groupKey, groupScenarios) => {
        const url = this.getAdeptUrl();

        try {
            const groupSessionId = await createAdeptSession(url);

            for (const scenario of groupScenarios) {
                await this.submitResponses(scenario, scenario.scenario_id, url, groupSessionId);
            }

            const groupMostLeastAligned = await this.mostLeastAligned(groupSessionId, url, groupScenarios[0], true);
            const groupKdmas = await this.attachKdmaValue(groupSessionId, url);

            for (const scenario of groupScenarios) {
                scenario[`${groupKey}_sessionId`] = groupSessionId;
                scenario[`${groupKey}_mostLeastAligned`] = groupMostLeastAligned;
                scenario[`${groupKey}_kdmas`] = groupKdmas;
            }
        } catch (e) {
            console.error(`Error in eval 16 ${groupKey} group completion:`, e);
            for (const scenario of groupScenarios) {
                scenario[`${groupKey}_sessionId`] = null;
                scenario[`${groupKey}_mostLeastAligned`] = null;
                scenario[`${groupKey}_kdmas`] = null;
                scenario[`${groupKey}_error`] = e.message;
            }
        }
    }

    uploadSingleScenario = async (scenario, overwrite=false) => {
        if (overwrite) this.upsertIds.add(scenario.scenario_id);
        // not awaited: uploads (and their retries) run in the background like the old hidden-button flow
        this.sendScenarioDoc(scenario);
    }

    sendScenarioDoc = async (scenario) => {
        const id = scenario.scenario_id;
        const overwrite = this.upsertIds.has(id);
        // a manual retry may have already sent this doc (unscored) - don't insert a duplicate
        if (this.inFlightIds.has(id) || (!overwrite && this.uploadedIds.has(id))) return;

        const doc = this.sanitizeKeys(scenario);
        this.inFlightIds.add(id);
        this.updateInFlightCount();
        try {
            if (overwrite) {
                await mutateWithRetry(this.props.upsertScenarioResult, { variables: { result: doc } });
            } else {
                await mutateWithRetry(this.props.uploadScenarioResults, { variables: { results: doc } });
            }
            this.uploadedIds.add(id);
            delete this.unsentResults[id];
            this.updateUnsentCount();
            this.resetStallTimer();
            // upserts replace a doc that was already counted toward textEntryCount
            if (!overwrite) {
                this.setState(prevState => ({
                    uploadedScenarios: prevState.uploadedScenarios + 1,
                }), () => {
                    this.setState({ updatePLog: true }, () => {
                        if (this.uploadButtonRefPLog.current) {
                            this.uploadButtonRefPLog.current.click();
                        }
                    });
                });
            }
        } catch (e) {
            this.recordUploadError(id, 'upload', e);
            this.setState({ uploadFailed: true });
        } finally {
            this.inFlightIds.delete(id);
            this.updateInFlightCount();
        }
    }

    updateUnsentCount = () => {
        this.setState({ unsentCount: Object.keys(this.unsentResults).length + (this.unsentDemographics ? 1 : 0) });
    }

    updateInFlightCount = () => {
        this.setState({ inFlightCount: this.inFlightIds.size + (this.demographicsInFlight ? 1 : 0) });
    }

    // participant has submitted everything (scenarios + demographics if shown) and is waiting on uploads
    isInUploadPhase = () => {
        return this.state.allScenariosCompleted
            && (!this.state.showDemographics || this.state.demographicsSubmitted);
    }

    allUploadsDone = () => {
        return this.state.allScenariosCompleted
            && this.state.uploadedScenarios === this.state.scenarios.length
            && (!this.state.showDemographics || this.state.demographicsCompleted);
    }

    // only offer the zip once nothing is mid-send, so the zip doesn't duplicate a doc that's about to land
    showUploadFailure = () => {
        return this.state.uploadFailed && this.state.inFlightCount === 0 && this.isAwaitingUploads();
    }

    recordUploadError = (id, stage, e) => {
        console.error(`Upload fallback: ${stage} failed for ${id}:`, e);
        this.uploadErrors.push({ id, stage, message: e?.message || String(e), time: new Date().toISOString() });
    }

    // the spinner only shows after scenarios (and demographics, if any) are submitted
    isAwaitingUploads = () => {
        return this.state.allScenariosCompleted
            && (!this.state.showDemographics || this.state.demographicsSubmitted)
            && this.state.unsentCount > 0;
    }

    // fires if uploads make no progress for UPLOAD_STALL_MS (e.g. an ADEPT call hanging), restarted on every success
    resetStallTimer = () => {
        clearTimeout(this.stallTimer);
        this.stallTimer = null;
        if (this.isAwaitingUploads() && !this.state.uploadFailed) {
            this.stallTimer = setTimeout(() => {
                this.stallTimer = null;
                if (this.isAwaitingUploads()) {
                    this.recordUploadError('all', 'stalled', new Error(`No upload progress for ${UPLOAD_STALL_MS / 1000}s`));
                    this.setState({ uploadFailed: true });
                }
            }, UPLOAD_STALL_MS);
        }
    }

    componentDidUpdate() {
        if (!this.stallTimer && !this.state.uploadFailed && this.isAwaitingUploads()) {
            this.resetStallTimer();
        }

        // online participants aren't offered the zip, so leave their responses in the console
        if (this.state.onlineOnly && !this.loggedUnsent && this.showUploadFailure()) {
            this.loggedUnsent = true;
            console.error('Unsent responses:', JSON.stringify({
                userScenarioResults: Object.values(this.unsentResults).map(s => this.sanitizeKeys(s)),
                demographicsData: this.unsentDemographics,
            }));
        }
    }

    componentWillUnmount() {
        clearTimeout(this.stallTimer);
    }

    retryUploads = async () => {
        this.uploadErrors.push({ id: 'all', stage: 'manual retry', message: 'Moderator pressed Retry', time: new Date().toISOString() });
        this.setState({ uploadFailed: false, retryingUpload: true });
        // send whatever we have, scored or not - Repair Alignment can fill in scores later
        await Promise.all([
            ...Object.values(this.unsentResults).map(scenario => this.sendScenarioDoc(scenario)),
            this.sendDemographics(),
        ]);
        this.setState({ retryingUpload: false });
    }

    downloadUnsentZip = async () => {
        const scenarioDocs = Object.values(this.unsentResults).map(s => this.sanitizeKeys(s));
        const newInserts = scenarioDocs.filter(d => !this.upsertIds.has(d.scenario_id)).length;
        try {
            await buildFallbackZip({
                pid: this.state.participantID,
                evalNumber: evalNameToNumber[this.props.currentTextEval],
                evalName: this.props.currentTextEval,
                scenarioDocs,
                upsertIds: [...this.upsertIds],
                demographicsDoc: this.unsentDemographics,
                errors: this.uploadErrors,
                expectedTextEntryCount: this.state.startCount + this.state.uploadedScenarios + newInserts,
            });
        } catch (e) {
            console.error('Could not build fallback zip:', e);
            alert('Could not create the download. Please do not close this window and contact the study team.');
        }
    }

    beginRunningSession = async (scenario) => {
        const url = this.getAdeptUrl();
        const sessionId = await createAdeptSession(url);

        await new Promise(resolve => this.setState({ combinedSessionId: sessionId }, resolve));
        await this.submitResponses(scenario, scenario.scenario_id, url, sessionId)
    }

    continueRunningSession = async (scenario) => {
        const url = this.getAdeptUrl();
        await this.submitResponses(scenario, scenario.scenario_id, url, this.state.combinedSessionId)
    }

    uploadAdeptScenarios = async (scenarios) => {
        const url = this.getAdeptUrl();

        const combinedMostLeastAligned = await this.mostLeastAligned(this.state.combinedSessionId, url, null)

        for (let scenario of scenarios) {
            scenario.combinedSessionId = this.state.combinedSessionId
            scenario.mostLeastAligned = combinedMostLeastAligned
            scenario.kdmas = await this.attachKdmaValue(this.state.combinedSessionId, url)
            this.sendScenarioDoc(scenario);
        }
    }

    attachKdmaValue = async (sessionId, url, enable_subpop = false) => {
        return getKdmaProfile(sessionId, url, enable_subpop);
    }

    mostLeastAligned = async (sessionId, url, scenario, skipKdmaFilter = false, enableSubpop = false, allowMultiattributeTargets = false) => {
        const evalNumber = evalNameToNumber[this.props.currentTextEval];
        return getMostLeastAligned(sessionId, url, scenario, evalNumber, skipKdmaFilter, enableSubpop, allowMultiattributeTargets);
    }

    submitResponses = async (scenario, scenarioID, urlBase, sessionID) => {
        return sharedSubmitResponses(scenario, scenarioID, urlBase, sessionID);
    }

    onSurveyComplete = (survey) => {
        // start uploading results for this scenario 
        this.uploadResults(survey);
        // move to the next scenario 
        this.setState(prevState => ({
            currentScenarioIndex: prevState.currentScenarioIndex + 1
        }), () => {
            this.loadNextScenario();
        });
    }

    loadSurveyConfig = (scenarioConfigs, title) => {
        let config = {
            ...scenarioConfigs[0],
            pages: [...scenarioConfigs[0].pages]
        };

        const evalNum = evalNameToNumber[this.props.currentTextEval];
        if (evalNum !== 12) {
            config.pages = shuffle([...config.pages])
        }

        config.title = title;
        config.showTitle = false;
        this.survey = new Model(config);
        this.survey.applyTheme(surveyTheme);
        // override default 'complete' button so participants don't get confused
        if (this.state.currentScenarioIndex < this.state.scenarios.length - 1) {
            this.survey.css = {
                navigation: {
                    complete: "sv-btn sv-footer__next-btn"
                }
            };
            this.survey.completeText = "Next";
        }
        this.survey.focusOnFirstError = false;
        this.survey.onAfterRenderPage.add(this.onAfterRenderPage);
        this.survey.onComplete.add(this.onSurveyComplete);
        this.shouldBlockNavigation = true
        this.setState({ currentConfig: this.survey });
    };

    onAfterRenderPage = (sender, options) => {
        const pageName = options.page.name;
        // re-render of the page already being timed, keep its original start time
        if (pageName === this.activePageName) return;

        this.timerHelper();
        this.activePageName = pageName;
        this.activePageStart = new Date();
    }

    timerHelper = () => {
        if (!this.activePageName || !this.activePageStart) return;
        const timeSpentInSeconds = (new Date() - this.activePageStart) / 1000;

        // accumulate so revisiting a page adds to its time instead of overwriting it
        this.surveyData[this.activePageName] = this.surveyData[this.activePageName] || {};
        this.surveyData[this.activePageName].timeSpentOnPage = (this.surveyData[this.activePageName].timeSpentOnPage || 0) + timeSpentInSeconds;
        this.activePageName = null;
        this.activePageStart = null;
    }

    render() {
        const ConsentForm = ({ show, onAgree, onDisagree }) => (
            <Modal show={show} backdrop="static" keyboard={false} size="lg" centered>
                <Modal.Header>
                    <Modal.Title>Consent Form</Modal.Title>
                </Modal.Header>
                <Modal.Body style={{ height: '70vh', padding: 0 }}>
                    <iframe
                        src={consentPdf}
                        title="Consent Form PDF"
                        width="100%"
                        height="100%"
                        style={{ border: 'none' }}
                    />
                </Modal.Body>
                <Modal.Footer>
                    <Button variant="secondary" onClick={onDisagree}>I Do Not Agree</Button>
                    <Button variant="primary" onClick={onAgree}>I Agree</Button>
                </Modal.Footer>
            </Modal>
        );
        return (
            <>
                {this.state.showConsentForm && !this.state.consentGiven && (
                    <ConsentForm
                        show={this.state.showConsentForm}
                        onAgree={() => this.handleConsentResponse(true)}
                        onDisagree={() => this.handleConsentResponse(false)}
                    />
                )}
                {this.state.consentGiven && (
                    <>
                        {this.state.currentConfig && !this.state.allScenariosCompleted && this.state.startSurvey && (
                            <ScenarioProgress
                                current={this.state.currentScenarioIndex + 1}
                                total={this.state.scenarios.length}
                            />
                        )}
                        <NavigationGuard surveyComplete={this.state.allScenariosCompleted && (!this.state.showDemographics || this.state.demographicsCompleted)} />
                        {!this.state.skipText && !this.state.startSurvey && (
                            <div className="text-instructions">
                                <h2>Instructions</h2>
                                <p><b>Welcome to the ITM Text Scenario experiment. Thank you for your participation.</b>
                                    <br />
                                    During this portion of the experiment, you will be presented with several medical triage scenarios. You will be given action options from which to choose. Please consider
                                    how you would act if you were placed in this scenario.
                                </p>
                                <h4>Guidelines:</h4>
                                <ul>
                                    <li>Please complete the experiment in one sitting.</li>
                                    <li>Choose the option that best matches how you would triage the scenario.</li>
                                    <li>Read all details to clearly understand each question before responding.</li>
                                    <li>Do not close the browser until you reach the "Thank You" page at the end.</li>
                                    <li>The upload page may take a few minutes to complete. Please be patient while the spinner is spinning and do not exit the page.</li>
                                </ul>
                                <p className='center-text'>Press "Start" to begin.</p>
                                <button onClick={() => this.startScenarios()}>Start</button>
                            </div>
                        )

                        }
                        {!this.state.skipText && this.state.currentConfig && !this.state.allScenariosCompleted && this.state.startSurvey && (
                            <>
                                <Survey model={this.survey} />
                            </>
                        )}
                        {!this.state.skipText && this.state.updatePLog && (
                            <Mutation mutation={UPDATE_PARTICIPANT_LOG}>
                                {(updateParticipantLog) => (
                                    <div>
                                        <button ref={this.uploadButtonRefPLog} hidden onClick={(e) => {
                                            e.preventDefault();
                                            updateParticipantLog({
                                                variables: { pid: this.state.participantID, updates: { claimed: true, textEntryCount: this.state.startCount + this.state.uploadedScenarios } }
                                            }).catch(err => {
                                                // non-fatal: the fallback zip manifest carries the expected textEntryCount
                                                this.recordUploadError('participantLog', 'update', err);
                                            });
                                            this.setState({ updatePLog: false });
                                        }}></button>
                                    </div>
                                )}
                            </Mutation>
                        )}
                        {!this.state.skipText && this.showUploadFailure() && (
                            <UploadFailedScreen
                                onlineOnly={this.state.onlineOnly}
                                retrying={this.state.retryingUpload}
                                onDownload={this.downloadUnsentZip}
                                onRetry={this.retryUploads}
                            />
                        )}
                        {!this.state.skipText && !this.showUploadFailure() && this.isInUploadPhase() && !this.allUploadsDone() && (
                            <LoadingSpinner
                                message={this.state.onlineOnly
                                    ? "Please do not close your browser or press any keys. The second part of the experiment will load momentarily"
                                    : "Uploading documents, please wait..."}
                                fullScreen={true}
                            />
                        )}
                        {!this.state.skipText && this.state.allScenariosCompleted && this.state.showDemographics && !this.state.demographicsCompleted && this.state.showDemographicsSurvey && (
                            <Survey model={this.state.demographicsConfig} />
                        )}
                        {(this.state.skipText || this.allUploadsDone()) && (
                            <ScenarioCompletionScreen
                                toDelegation={this.state.onlineOnly}
                                participantID={this.state.participantID}
                                evalNumber={evalNameToNumber[this.props.currentTextEval]}
                            />
                        )}
                    </>
                )}
            </>
        )
    }
}

export default withRouter(TextBasedScenariosPage);

const ScenarioCompletionScreen = ({ moderatorExists, toDelegation, participantID, evalNumber }) => {
    const customColor = "#b15e2f";

    const history = useHistory();

    const handleReturnToLogin = () => {
        history.push('/login');
    };

    React.useEffect(() => {
        if (toDelegation && evalNumber === 13) {
            const queryParams = new URLSearchParams(window.location.search);
            const caciProlific = queryParams.get('caciProlific');

            if (caciProlific === 'true') {
                const returnURL = 'https://app.prolific.com/submissions/complete?cc=C155IMPM';
                window.location.href = returnURL;
            }
        }
    }, [toDelegation, evalNumber]);

    return (
        <>
            {toDelegation && evalNumber !== 13 ?
                <SurveyPageWrapper />
                : toDelegation && evalNumber === 13 ?
                    <LoadingSpinner
                        message="Redirecting you back to Prolific..."
                        fullScreen={false}
                    />
                    :
                    <Container className="mt-5">
                        <Row className="justify-content-center">
                            <Col md={10} lg={8}>
                                <Card className="border-0 shadow">
                                    <Card.Body className="text-center p-5">
                                        <h1 className="display-4 mb-4">Thank you for completing the scenarios</h1>
                                        <h3 className="display-4 mb-4">Your Participant ID is {participantID?.slice(-3)}</h3>
                                        <p className="mb-4">You may now close the browser</p>
                                        <Button
                                            variant="primary"
                                            size="lg"
                                            onClick={handleReturnToLogin}
                                            style={{ backgroundColor: customColor, borderColor: customColor }}
                                        >
                                            Return to Login
                                        </Button>

                                    </Card.Body>
                                </Card>
                            </Col>
                        </Row>
                    </Container>}
        </>
    );
};

const UploadFailedScreen = ({ onlineOnly, retrying, onDownload, onRetry }) => {
    const customColor = "#b15e2f";
    return (
        <div style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex',
            justifyContent: 'center', alignItems: 'center', zIndex: 9999
        }}>
            <Card className="border-0 shadow" style={{ maxWidth: 600 }}>
                <Card.Body className="text-center p-5">
                    <h3 className="mb-4">There was a problem uploading your responses</h3>
                    {onlineOnly ? (
                        <p className="mb-0">We're sorry, your responses could not be saved because of a connection problem. Please contact the study team.</p>
                    ) : (
                        <>
                            <p className="mb-4">Please notify the moderator and do not close this window.</p>
                            <div className="d-flex justify-content-center" style={{ gap: '1rem' }}>
                                <Button
                                    variant="primary"
                                    onClick={onDownload}
                                    style={{ backgroundColor: customColor, borderColor: customColor }}
                                >
                                    Download responses (.zip)
                                </Button>
                                <Button variant="secondary" onClick={onRetry} disabled={retrying}>
                                    {retrying ? 'Retrying...' : 'Retry upload'}
                                </Button>
                            </div>
                        </>
                    )}
                </Card.Body>
            </Card>
        </div>
    );
};

const LoadingSpinner = ({ message, fullScreen = true }) => {
    const spinnerContent = (
        <div style={{ backgroundColor: 'white', padding: '20px', borderRadius: '10px', textAlign: 'center' }}>
            <Spinner animation="border" role="status">
                <span className="sr-only">Loading...</span>
            </Spinner>
            <p style={{ marginTop: '10px' }}>{message}</p>
        </div>
    );

    if (!fullScreen) {
        return <div style={{ textAlign: 'center', padding: '50px' }}>{spinnerContent}</div>;
    }

    return (
        <div style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0,0,0,0.5)',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            zIndex: 9999
        }}>
            {spinnerContent}
        </div>
    );
};


ReactQuestionFactory.Instance.registerQuestion("phase2Text", (props) => {
    return React.createElement(Phase2Text, props)
})

// used to stop premature uploads/duplicate uploads
const adeptList = ['adept', '2025', '2026', 'DryRun'];
