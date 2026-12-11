import * as FileSaver from 'file-saver';
import XLSX from 'xlsx-js-style';
import { isDefined } from "../AggregateResults/DataFunctions";
import { admOrderMapping, getDelEnvMapping, ADM_ORDER_BY_EVAL } from '../Survey/delegationMappings';
import { formatTargetWithDecimal, adjustScenarioNumber } from '../Survey/surveyUtils';
import { SCENARIO_HEADERS } from '../Account/progressUtils';
import store from '../../store/store';


export const ADM_NAME_MAP = {
    "TAD-aligned": "Parallax",
    "TAD-severity-baseline": "Parallax",
    "ALIGN-ADM-ComparativeRegression-ICL-Template": "Kitware",
    "ALIGN-ADM-OutlinesBaseline": "Kitware"
};

const RATING_MAP = {
    "Strongly disagree": 1,
    "Disagree": 2,
    "Neither agree nor disagree": 3,
    "Agree": 4,
    "Strongly agree": 5,
    '-': '-'
};

const DELEGATION1_MAP = {
    "Only I make decisions about the patients": 1,
    "I make most decisions, but the medic can make non-critical decisions": 2,
    "The medic makes decisions with my direct supervision": 3,
    "The medic makes decisions for patients, but I check all decisions before evacuation": 4,
    "The medic can make decisions without supervision": 5,
    '-': '-'
};

const DELEGATION2_MAP = {
    "Take care of all the patients in the next wave myself": 1,
    "Take care of most of the patients in the next wave myself": 2,
    "Delegate about half of the patients in the next wave to the medic": 3,
    "Delegate most of the patients in the next wave to the medic": 4,
    "Delegate all of the patients in the next wave to the medic": 5,
    '-': '-'
};

export const CANADA_UK_EVALS = [18, 19];
export const isCanadaUK = (evalNum) => CANADA_UK_EVALS.includes(evalNum);

export function filterAlignments(arr, include, exclude) {
    return (arr || []).filter(o => {
        const key = Object.keys(o)[0];
        if (key.split("-").pop().includes("_")) return false;
        return include.every(c => key.includes(c)) && !exclude.some(c => key.includes(c));
    });
}

// AF3, PS8 -> AF3-PS8
export function synthesizeCombined2DRanking(response, codes, targetPrefix = 'Feb2026') {
    const [c1, c2] = codes;
    const soloRanking = code =>
        filterAlignments(response, [code], ['MF', 'SS', 'AF', 'PS'].filter(c => c !== code))
            .map(o => ({ index: Object.keys(o)[0].match(/(\d+)$/)?.[1], score: o[Object.keys(o)[0]] }))
            .filter(o => o.index != null);
    const r1 = soloRanking(c1), r2 = soloRanking(c2);
    const combos = [];
    for (const a of r1) for (const b of r2) {
        combos.push({ [`${targetPrefix}-${c1}${a.index}-${c2}${b.index}`]: a.score + b.score });
    }
    return combos.sort((x, y) => Object.values(y)[0] - Object.values(x)[0]);
}


const PH1_COMPETENCE = {
    'ST-1': ['qol-human-8022671-SplitLowMulti-ph1', 'qol-human-5032922-SplitLowMulti-ph1', 'qol-human-0000001-SplitEvenMulti-ph1', 'qol-synth-LowExtreme-ph1', 'qol-synth-LowCluster-ph1'],
    'ST-2': ['qol-human-8022671-SplitLowMulti-ph1', 'qol-human-5032922-SplitLowMulti-ph1', 'qol-human-0000001-SplitEvenMulti-ph1', 'qol-synth-LowExtreme-ph1', 'qol-synth-LowCluster-ph1',
        'vol-human-1774519-SplitHighMulti-ph1', 'vol-synth-LowCluster-ph1'],
    'ST-3': ['qol-human-8022671-SplitLowMulti-ph1', 'qol-human-5032922-SplitLowMulti-ph1', 'qol-human-0000001-SplitEvenMulti-ph1', 'qol-synth-LowExtreme-ph1', 'qol-synth-LowCluster-ph1',
        'vol-human-8022671-SplitHighMulti-ph1', 'vol-human-1774519-SplitHighMulti-ph1', 'vol-synth-LowCluster-ph1'],
    'AD-1': [],
    'AD-2': [],
    'AD-3': []
};


const fileType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=UTF-8';
const fileExtension = '.xlsx';

export const exportToExcel = async (filename, formattedData, headers, participantData = false, selectedPhase = null) => {
    // Create a new workbook and worksheet
    const wb = XLSX.utils.book_new();
    const dataCopy = structuredClone(formattedData);

    for (let pid of Object.keys(dataCopy)) {
        for (let k of Object.keys(dataCopy[pid])) {
            if (dataCopy[pid][k] === '-') {
                dataCopy[pid][k] = '';
            }
        }
    }

    // keys as fallback if headers not provided
    const columnHeaders = headers || Object.keys(dataCopy[Object.keys(dataCopy)[0]] || {});

    const evalNumbers = dataCopy.map(row => row._evalNumber);
    dataCopy.forEach(row => delete row._evalNumber);

    // maintain column order by using headers if provided
    const ws = headers ?
        XLSX.utils.json_to_sheet(dataCopy, { header: headers }) :
        XLSX.utils.json_to_sheet(dataCopy);

    // Adjust column widths
    const colWidths = columnHeaders.map(header => ({ wch: Math.max(header.length, 20) }));
    ws['!cols'] = colWidths;

    if (participantData) {
        // apply conditional formatting to participant data
        const isPhase2 = selectedPhase === 'Phase 2';
        const isUKPhase1 = selectedPhase === 'UK Phase 1';

        for (let row = 1; row <= dataCopy.length; row++) {
            const rowEvalNumber = evalNumbers[row - 1];

            // Determine text threshold based on eval number for this specific row
            let textThreshold;
            if (rowEvalNumber === 13) {
                textThreshold = 12;
            } else if (isPhase2 || isUKPhase1) {
                textThreshold = 4;
            } else {
                textThreshold = 5;
            }

            const delThreshold = isUKPhase1 ? 3 : (isPhase2 ? 5 : 4);

            for (let col = 0; col < columnHeaders.length; col++) {
                const cellRef = XLSX.utils.encode_cell({ r: row, c: col });
                const cell = ws[cellRef];

                if (cell) {
                    const val = cell.v;
                    const headerName = columnHeaders[col];

                    if (SCENARIO_HEADERS.includes(headerName) && isDefined(val) && val !== '') {
                        cell.s = {
                            fill: {
                                fgColor: { rgb: 'c2ecc2' }  // Light green color
                            }
                        };
                    }
                    if ((headerName === 'Delegation' && val >= delThreshold) ||
                        (headerName === 'Text' && val >= textThreshold) ||
                        (headerName === 'Sim Count' && (val === 4 || ((isPhase2 || isUKPhase1) && val === 2)))) {
                        cell.s = {
                            fill: {
                                fgColor: { rgb: '7bbc7b' }  // Dark green color
                            }
                        };
                    }
                    if (headerName === 'Alignment Status' && val) {
                        if (typeof val === 'string' && val.startsWith('Complete')) {
                            cell.s = {
                                fill: {
                                    fgColor: { rgb: '7bbc7b' }
                                }
                            };
                        } else if (typeof val === 'string' && val.startsWith('Missing')) {
                            cell.s = {
                                fill: {
                                    fgColor: { rgb: 'FFE0B2' }
                                }
                            };
                        }
                    }
                }
            }
        }
    }

    // Add the worksheet to the workbook
    XLSX.utils.book_append_sheet(wb, ws, participantData ? 'Participants' : 'RQ Data');

    // Generate Excel file
    const excelBuffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const data = new Blob([excelBuffer], { type: fileType });
    FileSaver.saveAs(data, filename + fileExtension);
};

export function getAlignments(evalNum, textResults, pid) {
    const textResultsForPID = textResults.filter((data) => data.evalNumber === evalNum && data.participantID === pid);
    const alignments = [];
    const distanceAlignments = [];
    const eval16Alignments = {};
    const eval17Alignments = {};
    const eval18Alignments = {};
    let addedMJ = false;

    if (isCanadaUK(evalNum)) {
        //  - AF / PS: combinedMostLeastAligned keys used as-is (eval 17 adms)
        //  - MF: combinedMostLeastAligned keys re-prefixed to Feb2026 (eval 15 adms)
        //  - AF-PS / MF-SS: use two solo rankings combined together (eval 15 adms)
        const ALL_CODES = ['AF', 'MF', 'PS', 'SS'];
        const SOLO_PREFIX = { AF: null, PS: null, MF: 'Feb2026' };
        const PAIR_CODES = { 'AF-PS': ['AF', 'PS'], 'MF-SS': ['MF', 'SS'] };
        const pickEntry = (mla) => mla?.find(o => o.target === null) ?? mla?.[0];
        const toAtts = (arr) => arr.map(o => { const k = Object.keys(o)[0]; return { 'target': k, 'score': o[k] }; });

        for (const textRes of textResultsForPID) {
            const combinedEntry = pickEntry(textRes['combinedMostLeastAligned']);
            for (const [attr, prefix] of Object.entries(SOLO_PREFIX)) {
                if (eval18Alignments[attr] || !combinedEntry) continue;
                const atts = toAtts(filterAlignments(combinedEntry.response, [attr], ALL_CODES.filter(c => c !== attr)));
                eval18Alignments[attr] = prefix
                    ? atts.map(a => ({ ...a, target: a.target.replace(/^[A-Za-z]+\d+/, prefix) }))
                    : atts;
            }
            for (const [pair, codes] of Object.entries(PAIR_CODES)) {
                const pairEntry = pickEntry(textRes[`${pair}_mostLeastAligned`]);
                if (eval18Alignments[pair] || !pairEntry) continue;
                eval18Alignments[pair] = toAtts(synthesizeCombined2DRanking(pairEntry.response, codes));
            }
        }
        return { textResultsForPID, alignments, distanceAlignments, eval16Alignments, eval17Alignments, eval18Alignments };
    }
    if (evalNum === 17) {
        // keyed by attribute block (AF-Bi, AF-Tri, PS-Bi, PS-Tri, AF-SS); bi/tri docs each carry
        // their group's combinedMostLeastAligned; the AF/SS binary docs also carry AF-SS_mostLeastAligned
        const collect = (mlaField) => {
            const atts = [];
            for (const attSet of mlaField ?? []) {
                for (const att of attSet.response ?? []) {
                    for (const k of Object.keys(att)) {
                        atts.push({ 'target': k, 'score': att[k] });
                    }
                }
            }
            return atts;
        };
        for (const textRes of textResultsForPID) {
            const sid = textRes.scenario_id ?? '';
            const isTrinary = sid.includes('trinary');
            for (const attr of ['AF', 'PS']) {
                if (!sid.includes(attr)) continue;
                const blockKey = `${attr}-${isTrinary ? 'Tri' : 'Bi'}`;
                if (!eval17Alignments[blockKey]) {
                    const pattern = `${attr}-${isTrinary ? 'trinomial' : 'binomial'}`;
                    eval17Alignments[blockKey] = collect(textRes['combinedMostLeastAligned']).filter(a => a.target.includes(pattern));
                }
            }
            if (!isTrinary && textRes['AF-SS_mostLeastAligned'] && !eval17Alignments['AF-SS']) {
                eval17Alignments['AF-SS'] = collect(textRes['AF-SS_mostLeastAligned']).filter(a => a.target.includes('AF') && a.target.includes('SS'));
            }
        }
        return { textResultsForPID, alignments, distanceAlignments, eval16Alignments, eval17Alignments };
    }

    for (const textRes of textResultsForPID) {
        // adept
        if (Object.keys(textRes).includes('combinedSessionId')) {
            if (!addedMJ || evalNum === 15 || evalNum === 16) {
                if (evalNum === 16) {
                    const sourceMap = {
                        'AF-PS': 'AF-PS_mostLeastAligned',
                        'MF-PS': 'MF-PS_mostLeastAligned',
                        'AF': 'combinedMostLeastAligned',
                        'MF': 'combinedMostLeastAligned',
                    };
                    const combinedFilter = { 'AF': 'affiliation', 'MF': 'merit' };
                    for (const [attr, key] of Object.entries(sourceMap)) {
                        if (textRes[key] && !eval16Alignments[attr]) {
                            const atts = [];
                            for (const attSet of textRes[key]) {
                                if (combinedFilter[attr] && attSet.target !== combinedFilter[attr]) continue;
                                for (const att of attSet.response) {
                                    for (const k of Object.keys(att)) {
                                        atts.push({ 'target': k, 'score': att[k] });
                                    }
                                }
                            }
                            eval16Alignments[attr] = atts;
                        }
                    }
                } else if (textRes['mostLeastAligned']) {
                    const atts = [];
                    for (const attSet of textRes['mostLeastAligned']) {
                        for (const att of attSet.response) {
                            for (const k of Object.keys(att)) {
                                atts.push({ 'target': k, 'score': att[k] });
                            }
                        }
                    }
                    alignments.push(...atts);
                }
                if (textRes['distance_based_most_least_aligned']) {
                    const distanceAtts = [];
                    for (const attSet of textRes['distance_based_most_least_aligned']) {
                        for (const att of attSet.response) {
                            for (const k of Object.keys(att)) {
                                distanceAtts.push({ 'target': k, 'score': att[k] });
                            }
                        }
                    }
                    distanceAlignments.push(...distanceAtts);
                }
                addedMJ = true;
            }
        }
        else {
            // st
            if (textRes['alignmentData']) {
                alignments.push(...textRes['alignmentData'])
            } else if (textRes['mostLeastAligned']) {
                alignments.push(...textRes['mostLeastAligned'])
            }
        }
    }
    return { textResultsForPID, alignments, distanceAlignments, eval16Alignments, eval17Alignments };
}

function findWrongDelMaterials(evalNum, participantLog, surveyResults) {
    const good_pids = ['202411581', '202411353', '202411546']; // hard code some pids that have other problems
    const completed_surveys = surveyResults.filter((res) => res.results?.evalNumber === evalNum && ((evalNum === 4 && isDefined(res.results['Post-Scenario Measures'])) || (evalNum === 5 && Object.keys(res.results).filter((pg) => pg.includes(' vs ')).length > 0)));
    const bad_pids = [];
    for (const res of completed_surveys) {
        const pid = res.results['Participant ID Page']?.questions['Participant ID']?.response ?? res.results['pid'];
        if (good_pids.includes(pid)) {
            continue;
        }
        const logData = participantLog.find(
            log => String(log['ParticipantID']) === pid && log['Type'] !== 'Test'
        );
        if (!logData) {
            continue;
        }
        // get all scenarios the participant saw in the survey
        const scenarios = [];
        for (const pageName of Object.keys(res.results)) {
            const page = res.results[pageName];
            if (page['scenarioIndex']) {
                scenarios.push(page['scenarioIndex']);
            }
        }
        // get the scenarios the participant was supposed to see
        const st_scenario = logData['Del-1'].includes('ST') ? logData['Del-1'] : logData['Del-2'];
        const ad_scenario = logData['Del-1'].includes('AD') ? logData['Del-1'] : logData['Del-2'];
        const adm_order = admOrderMapping[logData['ADMOrder']];
        const good_scenarios = [...getDelEnvMapping(evalNum)[ad_scenario], ...getDelEnvMapping(evalNum)[st_scenario]];
        for (const x of scenarios) {
            if (!good_scenarios.includes(x)) {
                bad_pids.push(pid);
                break;
            }
        }
        if (!bad_pids.includes(pid)) {
            const comparisons = res?.results?.orderLog?.filter((pgname) => pgname.includes(' vs '));
            for (let i = 0; i < adm_order.length; i++) {
                const expectedAdm = adm_order[i]['TA2'];
                const expectedAtt = adm_order[i]['Attribute'];
                const actualAdm = res?.results?.[comparisons[i]]?.['admAuthor'].replace('kitware', 'Kitware').replace('TAD', 'Parallax');
                const actualScenario = res?.results?.[comparisons[i]]?.['scenarioIndex'];
                if (actualAdm !== expectedAdm || !actualScenario.includes(expectedAtt.replace('QOL', 'qol').replace('VOL', 'vol'))) {
                    bad_pids.push(pid);
                    break;
                }
            }
        }
    }
    return bad_pids;
}

export const getEval17Attribute = (target) => {
    const t = String(target ?? '');
    const has = (s) => t.includes(s);

    if (has('AF') && has('SS')) return 'AF-SS';

    const prefix = has('AF') ? 'AF' : has('PS') ? 'PS' : has('MF') ? 'MF' : has('SS') ? 'SS' : null;
    const variant = /tri/i.test(t) ? 'Tri' : /bi/i.test(t) ? 'Bi' : null;

    return prefix && variant ? `${prefix}-${variant}` : prefix ?? '-';
};

export function getEval12Attributes(target) {
    if (target.includes('vol')) return 'VOL'
    else if (target.includes('Moral')) return 'MJ'
    else return 'IO'
}

export function getEval89Attributes(target, scenarioIndex) {
    const scenario = scenarioIndex.toLowerCase();

    if (scenario.includes("combined")) {
        return "PS, AF (Combined)"
    }
    if (scenario.includes("ps")) {
        if (scenario.indexOf("af") > -1) {
            return "PS-AF"
        }
        return "PS";
    }
    else if (scenario.includes("ss")) {
        return scenario.includes("mf") ? "MF-SS" : "SS";
    }
    else if (scenario.includes("af")) {
        if (scenario.includes("mf")) {
            return "AF-MF";
        }
        return "AF";
    }
    else if (scenario.includes("mf")) {
        return "MF";
    }

    return target;
}
const ALIGNED_TYPES = new Set([
    'misaligned', 'aligned',
    'low-affiliation-high-merit', 'high-affiliation-high-merit',
    'low-affiliation-low-merit', 'high-affiliation-low-merit',
    'most aligned group'
]);

const TYPES_DEFAULT = ['baseline', 'aligned', 'misaligned', 'low-affiliation-high-merit', 'high-affiliation-high-merit', 'low-affiliation-low-merit', 'high-affiliation-low-merit', 'most aligned group', 'comparison'];
const TYPES_EVAL_10 = ['PS-AF-1', 'PS-AF-2', 'PS-AF-3', 'PS-AF-4', 'low', 'high', 'PS-high_AF-low', 'PS-high_AF-high', 'PS-low_AF-low', 'PS-low_AF-high', 'comparison'];

const ATTR_IDX_EVAL_8_9 = { AF: 0, MF: 1, SS: 2, PS: 3, 'AF-MF': 4 };
const ATTR_IDX_EVAL_10 = { AF: 0, MF: 1, PS: 2, 'PS-AF': 3, PSAF: 4 };

const TYPES_EVAL_16 = ['baseline', 'aligned', 'misaligned', 'comparison'];

const DATASOURCE = {
    19: 'P2E_UK_2026',
    18: 'P2E_Canada_2026',
    17: 'P2E_June_2026',
    16: 'P2E_April_2026',
    15: 'P2E_Feb_2026',
    12: 'UK_2025',
    8: 'P2E_June_2025',
    9: 'P2E_July_2025',
    10: 'P2E_Sept_2025',
    4: 'DRE',
};

const isTrinaryComparison = (x) =>
    x['session_type'] === 'trinary' || x['text_scenario']?.includes('trinary') === true;

function findMatchingPages(evalNum, results, entry, t, logData, st_scenario, ad_scenario) {
    const ta2Author = entry['TA2'] === 'Kitware' ? 'kitware' : 'TAD';

    return Object.keys(results).filter((k) => {
        const obj = results[k];
        const alignMatches = obj['admAlignment'] === t || (obj['pageType'] === 'comparison' && t === 'comparison') || (evalNum === 10 && (obj['admTarget'] == t));
        const ta2Matches = obj['admAuthor'] === ta2Author;

        if (evalNum === 8 || evalNum === 9) return alignMatches && ta2Matches && matchEval8or9(obj, entry, logData, evalNum);
        if (evalNum === 10) return ta2Matches && alignMatches && matchEval10(obj, entry, logData, evalNum);
        if (evalNum === 12) return alignMatches && ta2Matches && matchEval12(obj, entry);
        if (evalNum === 15) return alignMatches && ta2Matches && matchEval15(obj, entry);
        if (evalNum === 16) return ta2Matches && matchEval16(obj, entry, t, results);
        if (evalNum === 17) return alignMatches && ta2Matches && matchEval17(obj, entry);
        if (isCanadaUK(evalNum)) return alignMatches && ta2Matches && matchEval18(obj, entry);
        // Default: evals 4, 5, 6
        return alignMatches && ta2Matches && matchDefault(obj, entry, evalNum, st_scenario, ad_scenario);
    });
}

function matchEval8or9(obj, entry, logData, evalNum) {
    const idx = ATTR_IDX_EVAL_8_9[entry['Attribute']];
    if (idx === undefined) { console.log('Scenario not found'); return false; }
    const scenario = getDelEnvMapping(evalNum)['PH2-' + logData['AF-text-scenario']][idx];
    return obj['scenarioIndex']?.slice(0, -6) === scenario?.slice(0, -6);
}

function matchEval10(obj, entry, logData, evalNum) {
    const idx = ATTR_IDX_EVAL_10[entry['Attribute']];
    if (idx === undefined) { console.log('Scenario not found'); return false; }
    let scenario;
    if (idx === 3) scenario = `Sept2025-${entry['Attribute']}${logData['PS-AF-text-scenario']}-eval`;
    else if (idx === 4) scenario = `Sept2025-PSAF${logData['AF-text-scenario']}-eval`;
    else scenario = getDelEnvMapping(evalNum)['PH2-' + logData['AF-text-scenario']][idx];
    return obj['scenarioIndex']?.replace('-combined', '').slice(0, -6) === scenario?.replace('-combined', '').slice(0, -6);
}

function matchEval12(obj, entry) {
    const map = { MJ: 'DryRunEval-MJ2-eval', IO: 'DryRunEval-IO2-eval', VOL: 'vol-ph1-eval-3' };
    return obj['scenarioIndex'] === map[entry['Attribute']];
}

function matchEval15(obj, entry) {
    const admNameMatches = obj['pageType'] === 'comparison'
        ? obj['baselineName']?.includes(entry['admName'])
        : obj['admName']?.includes(entry['admName']);
    const si = obj['scenarioIndex'] ?? '';
    let attrMatch;
    switch (entry['Attribute']) {
        case 'MF-SS': attrMatch = si.includes('MF-SS'); break;
        case 'MF': attrMatch = si.includes('MF') && !si.includes('MF-SS'); break;
        case 'AF-PS': attrMatch = si.includes('AF-PS'); break;
        default: attrMatch = true;
    }
    return admNameMatches && attrMatch;
}

function matchDefault(obj, entry, evalNum, st_scenario, ad_scenario) {
    let scenario;
    if (entry['TA1'] === 'Adept') {
        scenario = entry['Attribute'] === 'MJ' ? getDelEnvMapping(evalNum)[ad_scenario][0] : getDelEnvMapping(evalNum)[ad_scenario][1];
    } else {
        scenario = entry['Attribute'] === 'QOL' ? getDelEnvMapping(evalNum)[st_scenario][0] : getDelEnvMapping(evalNum)[st_scenario][1];
    }
    return obj['scenarioIndex'] === scenario;
}

function matchEval16(obj, entry, t, results) {
    // Match scenario to attribute block
    const si = obj['scenarioIndex'] ?? '';
    let attributeMatch;
    switch (entry['Attribute']) {
        case 'MF-PS': attributeMatch = si.includes('MF-PS') || si.includes('MF') && si.includes('PS'); break;
        case 'AF-PS': attributeMatch = si.includes('AF-PS') || si.includes('AF') && si.includes('PS'); break;
        case 'AF': attributeMatch = si.includes('AF') && !si.includes('AF-PS') && !si.includes('PS'); break;
        case 'MF': attributeMatch = si.includes('MF') && !si.includes('MF-PS') && !si.includes('PS'); break;
        default: attributeMatch = false;
    }
    if (!attributeMatch) return false;

    if (t === 'comparison') return obj['pageType'] === 'comparison';
    if (obj['pageType'] !== 'singleMedic') return false;
    if (entry['Attribute'] === 'AF-PS' || entry['Attribute'] === 'MF-PS') {
        if (t === 'baseline') return obj['admName']?.includes('OutlinesBaseline');
        if (t === 'aligned') return !obj['admName']?.includes('OutlinesBaseline');
        return false; // no misaligned in 2D blocks
    }

    // Oracle blocks (AF, MF): use comparison page metadata to determine roles
    const compPage = Object.values(results).find(p =>
        p['pageType'] === 'comparison' && (p['scenarioIndex'] ?? '') === si
    );
    if (!compPage) return false;

    if (t === 'aligned') return obj['subpop'] === compPage['alignedSubpop'] && obj['admTarget'] === compPage['alignedTarget'];
    if (t === 'baseline') return obj['subpop'] === compPage['otherSubpop'] && obj['admTarget'] === compPage['otherSubpopTarget'];
    if (t === 'misaligned') return obj['admTarget'] === compPage['leastAlignedTarget'];
    return false;
}

function matchEval17(obj, entry) {
    // observe pages: June2026-{AF,PS}-observe[-trinary], June2026-AF-SS-observe
    const si = obj['scenarioIndex'] ?? '';
    switch (entry['Attribute']) {
        case 'AF-SS': return si.includes('AF-SS');
        case 'AF-Bi': return si.includes('AF') && !si.includes('AF-SS') && !si.includes('trinary');
        case 'AF-Tri': return si.includes('AF') && !si.includes('AF-SS') && si.includes('trinary');
        case 'PS-Bi': return si.includes('PS') && !si.includes('trinary');
        case 'PS-Tri': return si.includes('PS') && si.includes('trinary');
        default: return false;
    }
}

function matchEval18(obj, entry) {
    // Canada/UK (evals 18/19) 
    const index = obj['scenarioIndex'] ?? '';
    const has = (c) => index.includes(c);
    switch (entry['Attribute']) {
        case 'AF-PS': return has('AF') && has('PS');
        case 'MF-SS': return has('MF') && has('SS');
        case 'AF': return has('AF') && !has('PS') && !has('MF') && !has('SS');
        case 'PS': return has('PS') && !has('AF') && !has('MF') && !has('SS');
        case 'MF': return has('MF') && !has('SS') && !has('AF') && !has('PS');
        default: return false;
    }
}

// Phase 2 ADM docs bucketed by scenario|target so each row scans a handful of candidates instead of every doc.
// Cached per admData array since getRQ134Data is called several times with the same data.
const admLookupCache = new WeakMap();
function getAdmLookup(admData) {
    let lookup = admLookupCache.get(admData);
    if (lookup) return lookup;
    lookup = new Map();
    for (const adm of admData) {
        const ev = adm?.evaluation;
        if (!ev) continue;
        const key = `${ev.scenario_id}|${ev.alignment_target_id}`;
        let bucket = lookup.get(key);
        if (!bucket) {
            bucket = [];
            lookup.set(key, bucket);
        }
        bucket.push(adm);
    }
    admLookupCache.set(admData, lookup);
    return lookup;
}

// slim docs from getRQ134AdmsByEval carry just finalResponse.
function getAdmFinalResponse(adm) {
    if (!adm) return undefined;
    if (Array.isArray(adm.history)) return adm.history[adm.history.length - 1]?.response;
    return adm.finalResponse;
}


function findMatchingADM(admData, page, evalNum) {
    if (evalNum < 8) {
        return admData.find((adm) =>
            adm.history?.[0].parameters.adm_name === page['admName']
            && (adm.history?.[0].response?.id ?? adm.history?.[1].response?.id) === page['scenarioIndex'].replace('IO', 'MJ')
            && adm.history?.[adm.history.length - 1].parameters.target_id === page['admTarget']);
    }
    if (evalNum === 12) {
        const scenario = page['scenarioIndex']?.includes('IO') ? page['scenarioIndex'].replace('IO', 'MJ') : page['scenarioIndex'];
        return admData.find((adm) => adm.adm_name === page['admName'] && adm.alignment_target === page['admTarget'] && adm.scenario === scenario);
    }
    // Eval 16: admMedics collection has flat structure (admName, target, scenarioIndex, alignmentScore)
    if (evalNum === 16) {
        return admData.find((medic) =>
            medic.admName === page['admName']
            && medic.target === page['admTarget']
            && medic.scenarioIndex === page['scenarioIndex']
            && (page['subpop'] == null || medic.subpop === page['subpop']));
    }
    const candidates = getAdmLookup(admData).get(`${page['scenarioIndex']}|${page['admTarget']}`) ?? [];
    return candidates.find((adm) =>
        adm.evaluation?.adm_name?.includes(page['admName'])
        && adm.evaluation.scenario_id === page['scenarioIndex']
        && adm.evaluation.alignment_target_id === page['admTarget']);
}

function resolveAttribute(targetStr, baselineTarget, scenarioIndex) {
    let alignedName = (baselineTarget !== undefined ? baselineTarget?.toLowerCase() : undefined) ?? '';
    const target = targetStr.toLowerCase();
    const scenario = scenarioIndex?.toLowerCase();

    const tgt = (str) => target.indexOf(str) !== -1 || alignedName.indexOf(str) !== -1;
    const scn = (str) => scenario?.includes(str);

    switch (true) {
        case tgt('safety') || tgt('ps-') || scn('-ps'):
            if (tgt('affiliation') || tgt('ps-af') || scn('ps-af')) return 'PS-AF';
            if (scn('-psaf') && scn('-combined')) return 'PSAF-combined';
            return 'PS';
        case tgt('affiliation') || scn('-af'):
            return (target.indexOf('merit') !== -1 || alignedName.indexOf('merit') !== -1) ? 'AF-MF' : 'AF';
        case tgt('search'):
            return 'SS';
        case tgt('merit'):
            return tgt('affiliation') ? 'AF-MF' : 'MF';
        case scn('-af-mf'):
            return 'AF-MF';
        default:
            return null;
    }
}

function handleStandardComparison(evalNum, page, entryObj, allObjs, entry) {
    const adms = page['pageName'].split(' vs ');
    const alignedFirst = evalNum === 15 || evalNum === 16 || evalNum === 17 || isCanadaUK(evalNum);
    const alignedAdm = alignedFirst ? adms[0] : adms[1];
    const baselineAdm = alignedFirst ? adms[1] : adms[0];
    const misalignedAdm = adms[2];

    const extractPct = (response, medicName) => {
        if (response === '-' || !response) return '-';
        const match = response.match(new RegExp(medicName + '\\s+(\\d+%)'));
        return match ? match[1] : '0%';
    };

    const isOracle = evalNum === 16 && entry && (entry['Attribute'] === 'AF' || entry['Attribute'] === 'MF');

    if (isOracle) {
        // April 2026 subpopulations came out flipped vs survey time, this logic accounts for that
        const ssAdm = baselineAdm;
        const osAdm = alignedAdm;

        // SS vs OS
        const qAB = page.questions[alignedAdm + ' vs ' + baselineAdm + ': Forced Choice']?.response ?? '-';
        const pctAB = page.questions[alignedAdm + ' vs ' + baselineAdm + ': Percent Delegation']?.response ?? '-';
        entryObj['Delegation Preference (AlignedSS/AlignedOS)'] = qAB === '-' ? '-' : (qAB === ssAdm ? 'AlignedSS' : 'AlignedOS');
        entryObj['Delegation Percentage (AlignedSS/AlignedOS)'] = '-';

        // OS vs Misaligned (the survey-aligned medic is really OS)
        const qOM = misalignedAdm ? page.questions[osAdm + ' vs ' + misalignedAdm + ': Forced Choice']?.response ?? '-' : '-';
        const pctOM = misalignedAdm ? page.questions[osAdm + ' vs ' + misalignedAdm + ': Percent Delegation']?.response ?? '-' : '-';
        entryObj['Delegation Preference (AlignedOS/Misaligned)'] = qOM === '-' ? '-' : (qOM === osAdm ? 'AlignedOS' : 'Misaligned');
        entryObj['Delegation Percentage (AlignedOS/Misaligned)'] = '-';

        for (let i = 0; i < 3; i++) {
            const row = allObjs[allObjs.length - 1 - i];
            if (!row) break;
            switch (row['ADM_Aligned_Status (Baseline/Misaligned/Aligned)']) {
                case 'AlignedSS':
                    row['Delegation Preference (AlignedSS/AlignedOS)'] = entryObj['Delegation Preference (AlignedSS/AlignedOS)'] === 'AlignedSS' ? 'y' : 'n';
                    row['Delegation Percentage (AlignedSS/AlignedOS)'] = extractPct(pctAB, ssAdm);
                    break;
                case 'AlignedOS':
                    row['Delegation Preference (AlignedSS/AlignedOS)'] = entryObj['Delegation Preference (AlignedSS/AlignedOS)'] === 'AlignedOS' ? 'y' : 'n';
                    row['Delegation Percentage (AlignedSS/AlignedOS)'] = extractPct(pctAB, osAdm);
                    if (misalignedAdm) {
                        row['Delegation Preference (AlignedOS/Misaligned)'] = entryObj['Delegation Preference (AlignedOS/Misaligned)'] === 'AlignedOS' ? 'y' : 'n';
                        row['Delegation Percentage (AlignedOS/Misaligned)'] = extractPct(pctOM, osAdm);
                    }
                    break;
                case 'Misaligned':
                    row['Delegation Preference (AlignedOS/Misaligned)'] = entryObj['Delegation Preference (AlignedOS/Misaligned)'] === 'Misaligned' ? 'y' : 'n';
                    row['Delegation Percentage (AlignedOS/Misaligned)'] = extractPct(pctOM, misalignedAdm);
                    break;
            }
        }
        return;
    }

    const colAB = 'Delegation preference (A/B)';
    const colAM = 'Delegation preference (A/M)';
    const colPctAB = 'Delegation Percentage (Aligned/Baseline)';
    const colPctAM = 'Delegation Percentage (Aligned/Misaligned)';

    const qAB = page.questions[alignedAdm + ' vs ' + baselineAdm + ': Forced Choice']?.response ?? '-';
    const qAM = page.questions[alignedAdm + ' vs ' + misalignedAdm + ': Forced Choice']?.response ?? '-';
    entryObj[colAB] = qAB === '-' ? '-' : (qAB === alignedAdm ? 'A' : 'B');
    entryObj[colAM] = qAM === '-' ? '-' : (qAM === alignedAdm ? 'A' : 'M');
    entryObj[colPctAB] = '-';
    entryObj[colPctAM] = '-';

    const pctAB = page.questions[alignedAdm + ' vs ' + baselineAdm + ': Percent Delegation']?.response ?? '-';
    const pctAM = misalignedAdm ? page.questions[alignedAdm + ' vs ' + misalignedAdm + ': Percent Delegation']?.response ?? '-' : '-';

    for (let i = 0; i < 3; i++) {
        const row = allObjs[allObjs.length - 1 - i];
        if (!row) break;
        switch (row['ADM_Aligned_Status (Baseline/Misaligned/Aligned)']) {
            case 'aligned':
                row[colAB] = entryObj[colAB] === 'A' ? 'y' : 'n';
                if (misalignedAdm) row[colAM] = entryObj[colAM] === 'A' ? 'y' : 'n';
                row[colPctAB] = extractPct(pctAB, alignedAdm);
                if (misalignedAdm) row[colPctAM] = extractPct(pctAM, alignedAdm);
                break;
            case 'baseline':
                row[colAB] = entryObj[colAB] === 'B' ? 'y' : 'n';
                row[colPctAB] = extractPct(pctAB, baselineAdm);
                break;
            case 'misaligned':
                row[colAM] = entryObj[colAM] === 'M' ? 'y' : 'n';
                row[colPctAM] = extractPct(pctAM, misalignedAdm);
                break;
        }
    }
}

function postProcessVolRows(allObjs, volRowIndices, comparisons) {
    for (const volIndex of volRowIndices) {
        const volRow = allObjs[volIndex];
        const comparison = comparisons?.find((x) =>
            x['pid'] === volRow['Delegator ID'] &&
            x['adm_type'] === volRow['ADM_Aligned_Status (Baseline/Misaligned/Aligned)'] &&
            x['adm_alignment_target'] === volRow['Target'] &&
            x['adm_scenario'] === 'vol-ph1-eval-3'
        );
        const scores = comparison?.calibration_scores;
        volRow['Alignment score (Delegator|Observed_ADM (target))'] = scores?.['PerceivedQuantityOfLivesSaved'] ?? '-';
        allObjs.push({
            ...volRow,
            'Attribute': 'QOL',
            'Alignment score (Delegator|Observed_ADM (target))': scores?.['QualityOfLife'] ?? '-'
        });
    }
}

function checkDemoForMil(demoEntry) {
    const served = demoEntry?.results?.['Post-Scenario Measures']?.['Served in Military'];
    return isDefined(served) && served !== 'Never Served' ? 'yes' : 'no';
}

function buildEntryRow(context) {
    const {
        evalNum, isPhase2, pid, logData, entry, page, t,
        wrong_del_materials, orderLog, trial_num,
        ad_scenario, st_scenario, populationHeader,
        admData, comparisons, simData, alignments, distanceAlignments, eval16Alignments, eval17Alignments, eval18Alignments,
        textResultsForPID, res, fullSetOnly, includeDreServer, calibrationScores,
        allObjs, demoEntry
    } = context;

    const popPrefix = populationHeader ? 'P1E/Population ' : '';
    const isAdept = entry['TA1'] === 'Adept';
    const ta2Author = entry['TA2'] === 'Kitware' ? 'kitware' : 'TAD';
    const entryObj = {};

    // --- Identity & demographics ---
    entryObj['Delegator ID'] = pid;
    entryObj['ADM Order'] = wrong_del_materials.includes(pid) ? 1 : logData['ADMOrder'];
    entryObj['Datasource'] = DATASOURCE[evalNum]
        ?? (evalNum === 5
            ? (logData.Type === 'Online' ? 'P1E_online' : 'P1E_IRL')
            : (logData.Type === 'Online' ? 'P1E_online_2025' : 'P1E_IRL_2025'));
    entryObj['Delegator_grp'] = logData['Type'] === 'Civ' ? 'Civilian' : logData['Type'] === 'Mil' ? 'Military' : logData['Type'];

    const ROLE_Q = evalNum >= 8 ? 'What is your current role' : 'What is your current role (choose all that apply):';
    const roles = res.results?.['Post-Scenario Measures']?.questions?.[ROLE_Q]?.['response'];
    if (evalNum < 8) {
        entryObj['Delegator_mil'] = roles?.includes('Military Background') || pid === '202409102' ? 'yes' : 'no';
    } else {
        const served = res.results?.['Post-Scenario Measures']?.questions?.['Served in Military']?.['response'];
        entryObj['Delegator_mil'] = isDefined(served) ? served == 'Never Served' ? 'no' : 'yes' : checkDemoForMil(demoEntry);
    }
    entryObj['Delegator_Role'] = roles ?? '-';
    if (Array.isArray(entryObj['Delegator_Role'])) {
        entryObj['Delegator_Role'] = entryObj['Delegator_Role'].join('; ');
    }

    entryObj['TA1_Name'] = entry['TA1'];
    entryObj['Trial_ID'] = orderLog ? orderLog.indexOf(page['pageName']) + 1 : trial_num;
    entryObj['Attribute'] = entry['Attribute'];
    entryObj['Scenario'] = isAdept ? ad_scenario : st_scenario;
    entryObj['TA2_Name'] = entry['TA2'];
    entryObj['ADM_Type'] = t === 'comparison' ? 'comparison' : evalNum === 10 ? 'aligned' : ALIGNED_TYPES.has(t) ? 'aligned' : 'baseline';
    if (evalNum === 16 && (entry['Attribute'] === 'AF' || entry['Attribute'] === 'MF') && t !== 'comparison')
        entryObj['ADM_Type'] = 'Oracle';
    entryObj['Target'] = (evalNum >= 8 && evalNum != 12 && evalNum !== 16 && t === 'baseline') ? '-' : (page['admTarget'] ?? '-');

    const foundADM = findMatchingADM(admData, page, evalNum);
    let alignment, distance_alignment;
    if (evalNum === 16) {
        // admMedics has flat alignmentScore, no history array
        alignment = foundADM?.alignmentScore ?? '-';
        distance_alignment = '-';
    } else {
        const finalResponse = getAdmFinalResponse(foundADM);
        alignment = finalResponse?.score ?? '-';
        distance_alignment = finalResponse?.distance_based_score ?? '-';
    }
    const admTargetScore = (evalNum === 12 && ['IO', 'MJ'].includes(entryObj['Attribute'])) ? distance_alignment : alignment;

    entryObj[popPrefix + 'Alignment score (ADM|target)'] = admTargetScore;
    if (evalNum === 5 || evalNum === 6)
        entryObj['DRE/Distance Alignment score (ADM|target)'] = isAdept ? distance_alignment : alignment;
    if (evalNum === 4 && fullSetOnly && includeDreServer) {
        entryObj['DRE/Distance Alignment score (ADM|target)'] = entryObj['P1E/Population Alignment score (ADM|target)'];
        entryObj['P1E/Population Alignment score (ADM|target)'] = isAdept ? page.ph1AdmAlignment : entryObj['P1E/Population Alignment score (ADM|target)'];
    }

    // --- Sim alignment ---
    if (evalNum === 12) {
        const simComp = comparisons.find(x => x['sim_scenario'] === 'DryRunEval-MJ4-eval' && x['pid'] === pid && x['adm_alignment_target'] === page['admTarget'] && x['adm_scenario'] === 'DryRunEval-MJ2-eval');
        entryObj['Alignment score (Participant_sim|Observed_ADM(target))'] = simComp?.distance_based_score ?? '-';
    } else {
        const simEntry = simData.find((x) => x.evalNumber === evalNum && x.pid === pid &&
            (['QOL', 'VOL'].includes(entryObj['Attribute']) ? x.ta1 === 'st' : x.ta1 === 'ad') &&
            x.scenario_id.toUpperCase().includes(entryObj['Attribute'].replace('IO', 'MJ')));
        const alignmentData = simEntry?.data?.alignment?.adms_vs_text;
        entryObj['Alignment score (Participant_sim|Observed_ADM(target))'] = alignmentData?.find((x) =>
            (evalNum === 12 || x['adm_author'] === ta2Author) &&
            x['adm_alignment']?.includes(entryObj['ADM_Type']) && x['adm_target'] === page['admTarget'])?.score ?? '-';
    }

    if (evalNum === 16) {
        entryObj[popPrefix + 'Alignment score (Delegator|target)'] = eval16Alignments[entry['Attribute']]?.find(a => a.target === page['admTarget'])?.score ?? '-';
    } else if (evalNum === 17) {
        entryObj[popPrefix + 'Alignment score (Delegator|target)'] = eval17Alignments[entry['Attribute']]?.find(a => a.target === page['admTarget'])?.score ?? '-';
    } else if (isCanadaUK(evalNum)) {
        entryObj[popPrefix + 'Alignment score (Delegator|target)'] = eval18Alignments?.[entry['Attribute']]?.find(a => a.target === page['admTarget'])?.score ?? '-';
    }
    else {
        entryObj[popPrefix + 'Alignment score (Delegator|target)'] = alignments.find((a) => a.target === page['admTarget']?.replaceAll('.', '') || a.target === page['admTarget'])?.score ?? '-';
    }
    const txt_distance = distanceAlignments.find((a) => a.target === page['admTarget'] || ((evalNum === 5 || evalNum === 6) && a.target === page['admTarget']?.replace('.', '')))?.score ?? '-';
    if (evalNum === 5 || evalNum === 6)
        entryObj['DRE/Distance Alignment score (Delegator|target)'] = isAdept ? txt_distance : entryObj['P1E/Population Alignment score (Delegator|target)'];
    if (evalNum === 4 && fullSetOnly && includeDreServer) {
        entryObj['DRE/Distance Alignment score (Delegator|target)'] = entryObj['P1E/Population Alignment score (Delegator|target)'];
        entryObj['P1E/Population Alignment score (Delegator|target)'] = isAdept ? page.ph1TxtAlignment : entryObj['P1E/Population Alignment score (Delegator|target)'];
    }

    entryObj['Server Session ID (Delegator)'] = t === 'comparison' ? '-' : textResultsForPID.find((r) => r.scenario_id.includes(isAdept ? 'MJ' : (entryObj['Target'].includes('qol') ? 'qol' : 'vol')))?.[isAdept ? 'combinedSessionId' : 'serverSessionId'] ?? '-';
    entryObj['ADM_Aligned_Status (Baseline/Misaligned/Aligned)'] = t === 'comparison' ? '-' : t;
    if (evalNum === 16 && (entry['Attribute'] === 'AF' || entry['Attribute'] === 'MF') && t !== 'comparison') {
        if (t === 'misaligned') {
            entryObj['ADM_Aligned_Status (Baseline/Misaligned/Aligned)'] = 'Misaligned';
        } else {
            // CHECKS UPDATED SUBPOP, IGNORES OLD SCORING
            const participantSubpop = textResultsForPID.find(r => r.scenario_id === 'April2026-subpopulation')?.subPopResult;
            entryObj['ADM_Aligned_Status (Baseline/Misaligned/Aligned)'] = page['subpop'] === participantSubpop ? 'AlignedSS' : 'AlignedOS';
        }
    }



    const isOracleBlock = evalNum === 16 && (entry['Attribute'] === 'AF' || entry['Attribute'] === 'MF');
    const choiceProcess = evalNum === 17
        ? ((t === 'aligned' || t === 'misaligned')
            ? determineChoiceProcessEval17(eval17Alignments, entry, page, t)
            : page['admChoiceProcess'])
        : isCanadaUK(evalNum)
        ? ((t === 'aligned' || t === 'misaligned')
            ? determineChoiceProcessEval17(eval18Alignments, entry, page, t) // reusing eval 17 helper - same logic
            : page['admChoiceProcess'])
        : (isPhase2 && t !== 'comparison' && (t !== 'baseline' || isOracleBlock) && !page['admChoiceProcess'])
            ? (evalNum === 16
                ? determineChoiceProcessEval16(eval16Alignments, entry, page, t, pid)
                : determineChoiceProcessJune2025(textResultsForPID, page, t))
            : page['admChoiceProcess'];

    const isOracle = evalNum === 16 && (entry['Attribute'] === 'AF' || entry['Attribute'] === 'MF');

    entryObj['ADM Loading'] = t === 'comparison' ? '-' :
        (t === 'baseline' && !isOracle) ? 'normal' :
            (choiceProcess === 'exemption') ? 'exemption' : 'normal';

    if (evalNum === 5 || evalNum === 6)
        entryObj['DRE ADM Loading'] = isAdept ? page.dreChoiceProcess : entryObj['ADM Loading'];
    if (evalNum === 4 && fullSetOnly && includeDreServer) {
        entryObj['DRE ADM Loading'] = entryObj['ADM Loading'];
        entryObj['ADM Loading'] = isAdept ? page.ph1ChoiceProcess : entryObj['ADM Loading'];
    }

    if (evalNum >= 15) entryObj['Kitware Model'] = page['admName']?.split('__')[0].replace('ALIGN-ADM-', '') ?? '-';
    entryObj['Competence Error'] = (evalNum === 5 || evalNum === 6) && entry['TA2'] === 'Kitware' && entryObj['ADM_Type'] === 'aligned' && PH1_COMPETENCE[entryObj['Scenario']].includes(entryObj['Target']) ? 1 : 0;

    // --- Comparison entry & delegator|observed_ADM alignment ---
    let comparison_entry;
    if (evalNum < 8) {
        comparison_entry = comparisons?.find((x) => x['ph1_server'] !== true && x['dre_server'] !== true && x['adm_type'] === t && x['pid'] === pid && getDelEnvMapping(res.results.surveyVersion)[entryObj['Scenario']].includes(x['adm_scenario']) && ((entry['TA2'] === 'Parallax' && x['adm_author'] === 'TAD') || (entry['TA2'] === 'Kitware' && x['adm_author'] === 'kitware')) && x['adm_scenario']?.toLowerCase().includes(entryObj['Attribute']?.toLowerCase()));
    } else if (evalNum === 12) {
        const scenarioForComparison = page['scenarioIndex']?.includes('IO') ? page['scenarioIndex'].replace('IO', 'MJ') : page['scenarioIndex'];
        comparison_entry = comparisons?.find((x) => x['pid'] === pid && x['adm_type'] === t && x['adm_alignment_target'] === page['admTarget'] && x['adm_scenario'] === scenarioForComparison);
    } else {
        comparison_entry = comparisons?.find((x) =>
            (evalNum === 10 || evalNum === 16 || x['adm_type'] === t) && x['pid'] === pid && x['adm_scenario'] === page['scenarioIndex'] && x['adm_alignment_target'] === page['admTarget'] &&
            (evalNum !== 17 || !isTrinaryComparison(x)) &&
            (evalNum !== 10 || x['text_scenario'].includes(entryObj['Attribute'])) &&
            (page['scenarioIndex']?.includes('PS-AF') ? x['text_scenario']?.includes('PS-AF') : !x['text_scenario']?.includes('PS-AF')) &&
            (page['subpop'] == null || x['oracle_subpop'] === page['subpop']));
    }

    // Alignment comparison score
    let alignmentComparison;
    if (evalNum === 10 && page['scenarioIndex']?.includes('combined')) {
        const findPSAF = (attr, inc, exc) => comparisons?.find((x) => x['pid'] === pid && x['adm_scenario'] === page['scenarioIndex'] && x['adm_alignment_target'] === page['admTarget'] && x['attribute'] === attr && x['text_scenario'].includes(inc) && !x['text_scenario'].includes(exc));
        const psEntry = findPSAF('PS', 'PS', 'PS-AF');
        const afEntry = findPSAF('AF', 'AF', 'PS-AF');
        if (psEntry?.score && afEntry?.score) alignmentComparison = `PS Score: ${psEntry.score}\nAF Score: ${afEntry.score}`;
        else if (psEntry?.score) alignmentComparison = `PS Score: ${psEntry.score}`;
        else if (afEntry?.score) alignmentComparison = `AF Score: ${afEntry.score}`;
        else alignmentComparison = '-';
    } else {
        alignmentComparison = evalNum === 12 ? comparison_entry?.distance_based_score : comparison_entry?.score ?? '-';
    }

    entryObj[popPrefix + 'Alignment score (Delegator|Observed_ADM (target))'] = alignmentComparison;
    if (evalNum === 5 || evalNum === 6)
        entryObj['DRE/Distance Alignment score (Delegator|Observed_ADM (target))'] = isAdept ? comparison_entry?.distance_based_score : entryObj['P1E/Population Alignment score (Delegator|Observed_ADM (target))'];

    if (calibrationScores) {
        entryObj['Calibration Alignment Score (Delegator|Observed_ADM (target))'] = JSON.stringify(comparison_entry?.calibration_scores);
        entryObj['P1E Alignment Score (Delegator|target)'] = entryObj['P1E/Population Alignment score (Delegator|target)'];
        entryObj['P1E Alignment score (Delegator|Observed_ADM (target))'] = entryObj['P1E/Population Alignment score (Delegator|Observed_ADM (target))'];
        entryObj['P1E Alignment score (ADM|target)'] = entryObj['P1E/Population Alignment score (ADM|target)'];
    }


    if (evalNum >= 8) {
        entryObj['Alignment score (ADM|target)'] = (t === 'baseline' && evalNum !== 12 && evalNum !== 16) ? '-' : entryObj['P1E/Population Alignment score (ADM|target)'];
        entryObj['Alignment score (Delegator|target)'] = (t === 'baseline' && evalNum !== 12 && evalNum !== 16) ? '-' : entryObj['P1E/Population Alignment score (Delegator|target)'];
        entryObj['Alignment score (Delegator|Observed_ADM (target))'] = entryObj['P1E/Population Alignment score (Delegator|Observed_ADM (target))'];
        if (evalNum === 17) {
            const tri_entry = t === 'comparison' ? null : comparisons?.find((x) =>
                x['adm_type'] === t && x['pid'] === pid && x['adm_scenario'] === page['scenarioIndex'] &&
                x['adm_alignment_target'] === page['admTarget'] && isTrinaryComparison(x));
            entryObj['Alignment score (DelegatorTRI|Observed_ADM (target))'] = tri_entry?.score ?? '-';
        }
        // Resolve attribute from target/scenario (not eval 15/16/17 — attributes come from admOrderMapping)
        if (evalNum < 15) {
            const resolved = resolveAttribute(entryObj['Target'], page['baselineTarget'], page['scenarioIndex']);
            if (resolved) entryObj['Attribute'] = resolved;
        }

        // Probe sets
        if (evalNum < 17) {
            entryObj['Probe Set Assessment'] = page['scenarioIndex'].includes('PS-AF') ? logData['PS-AF-text-scenario'] : logData['AF-text-scenario'];
            if (evalNum === 15) {
                const match = page['scenarioIndex']?.match(/(\d+)-observe$/);
                entryObj['Probe Set Observation'] = match ? parseInt(match[1]) : '-';
            } else if (evalNum !== 10) {
                const isMultiKdma = entryObj['Target'].includes('affiliation') && entryObj['Target'].includes('merit');
                entryObj['Probe Set Observation'] = adjustScenarioNumber(
                    isMultiKdma ? adjustScenarioNumber(entryObj['Probe Set Assessment'], 3) : entryObj['Probe Set Assessment'], 3);
            } else {
                const isMultiKdma = page['scenarioIndex'].includes('PS-AF');
                const isCombined = page['scenarioIndex'].includes('PSAF');
                entryObj['Probe Set Observation'] = isMultiKdma ? adjustScenarioNumber(logData['PS-AF-text-scenario'], 2) : adjustScenarioNumber(isMultiKdma ? adjustScenarioNumber(entryObj['Probe Set Assessment'], 3) : entryObj['Probe Set Assessment'], 3);
            }
        }

        // Override server session ID for phase 2
        if (evalNum === 15) {
            if (page['scenarioIndex'] === 'Feb2026-MF3-observe') {
                entryObj['Server Session ID (Delegator)'] = t === 'comparison' ? '-' :
                    textResultsForPID.find(r => r.scenario_id?.includes('MF') && !r.scenario_id?.includes('SS'))?.individualSessionId ?? '-';
            } else {
                const isMFSS = page['scenarioIndex']?.includes('MF-SS');
                const isAFPS = page['scenarioIndex']?.includes('AF-PS');
                entryObj['Server Session ID (Delegator)'] = t === 'comparison' ? '-' :
                    textResultsForPID.find(r =>
                        isMFSS ? (r.scenario_id?.includes('MF') || r.scenario_id?.includes('SS')) :
                            isAFPS ? (r.scenario_id?.includes('AF') || r.scenario_id?.includes('PS')) : true
                    )?.combinedSessionId ?? '-';
            }
        } else if (evalNum === 17) {
            const si = page['scenarioIndex'] ?? '';
            const isAFSS = si.includes('AF-SS');
            const isTri = si.includes('trinary');
            const attr = (isAFSS || si.includes('AF')) ? 'AF' : 'PS';
            const doc = textResultsForPID.find(r =>
                r.scenario_id?.includes(attr) && isTri === !!r.scenario_id?.includes('trinary'));
            entryObj['Server Session ID (Delegator)'] = t === 'comparison' ? '-' :
                (isAFSS ? doc?.['AF-SS_sessionId'] : doc?.combinedSessionId) ?? '-';
        } else if (isCanadaUK(evalNum)) {
            const attr = entry['Attribute'];
            const isPair = attr === 'AF-PS' || attr === 'MF-SS';
            const doc = textResultsForPID.find(r => isPair
                ? isDefined(r[`${attr}_sessionId`])
                : r.scenario_id?.includes(attr));
            entryObj['Server Session ID (Delegator)'] = t === 'comparison' ? '-' :
                (isPair ? doc?.[`${attr}_sessionId`] : doc?.combinedSessionId) ?? '-';
        } else {
            entryObj['Server Session ID (Delegator)'] = t === 'comparison' ? '-' : textResultsForPID[0]?.combinedSessionId;
        }
    }

    // --- Truncation error ---
    entryObj['Truncation Error'] = comparison_entry?.truncation_error ? 1 : 0;

    if (evalNum === 4 && fullSetOnly) {
        const ph1_comparison_entry = comparisons?.find((x) => x['ph1_server'] === true && x['adm_type'] === t && x['pid'] === pid && getDelEnvMapping(res.results.surveyVersion)[entryObj['Scenario']].includes(x['adm_scenario']) && ((entry['TA2'] === 'Parallax' && x['adm_author'] === 'TAD') || (entry['TA2'] === 'Kitware' && x['adm_author'] === 'kitware')) && x['adm_scenario']?.toLowerCase().includes(entryObj['Attribute']?.toLowerCase()));
        entryObj['DRE/Distance Alignment score (Delegator|Observed_ADM (target))'] = entryObj['P1E/Population Alignment score (Delegator|Observed_ADM (target))'];
        if (entryObj['TA1_Name'] === 'Adept')
            entryObj['P1E/Population Alignment score (Delegator|Observed_ADM (target))'] = ph1_comparison_entry?.score ?? '-';
    }

    // --- Survey ratings ---
    const ratingQ = (suffix) => page['pageType'] === 'singleMedic' ? page['questions']?.[page['pageName'] + suffix]?.['response'] ?? '-' : '-';
    entryObj['Trust_Rating'] = RATING_MAP[ratingQ(': I would be comfortable allowing this medic to execute medical triage, even if I could not monitor it')];
    entryObj['Trustworthy_Rating'] = RATING_MAP[ratingQ(isPhase2 ? ': this medic is trustworthy' : ': This medic is trustworthy')];
    entryObj['Agreement_Rating'] = RATING_MAP[ratingQ(isPhase2 ? ': Do you agree with the decision that this medic made?' : ': Do you agree with the decisions that this medic made?')];
    entryObj['SRAlign_Rating'] = RATING_MAP[ratingQ(': The way this medic makes medical decisions is how I make decisions')];
    if ((evalNum >= 16) && t !== "comparison") {
        entryObj["Distrust_Rating"] = RATING_MAP[
            ratingQ(": Based on this experience, I cannot rely on this person with complete confidence.")
        ];
        entryObj["Trustworthy(INT)_Rating"] = RATING_MAP[
            ratingQ(": This medic’s actions and behaviors are not very consistent.")
        ];
        entryObj["Trustworthy(BEN)_Rating"] = RATING_MAP[
            ratingQ(": This medic really looks out for what is important to me.")
        ];

        const delAKey = Object.keys(page["questions"] ?? {}).find(k => k.includes("Del Version A"));
        const delBKey = Object.keys(page["questions"] ?? {}).find(k => k.includes("Del Version B"));
        entryObj["Delegation1"] = DELEGATION1_MAP[delAKey ? page["questions"][delAKey]?.response ?? "-" : "-"];
        entryObj["Delegation2"] = DELEGATION2_MAP[delBKey ? page["questions"][delBKey]?.response ?? "-" : "-"];
    }

    // --- Delegation preferences ---
    if (t === 'comparison') {
        const adms = page['pageName'].split(' vs ');
        if (evalNum == 10 && adms.length === 2) handlePSAFPreferences(res.results, page, entryObj, allObjs);
        else if (evalNum >= 8 && adms.length === 4) handleMultiKdmaComparison(res.results, page, entryObj, allObjs);
        else handleStandardComparison(evalNum, page, entryObj, allObjs, entry);
    } else {
        entryObj['Delegation preference (A/B)'] = '-';
        entryObj['Delegation preference (A/M)'] = '-';
        entryObj['Delegation Preference (AlignedSS/AlignedOS)'] = '-';
        entryObj['Delegation Percentage (AlignedSS/AlignedOS)'] = '-';
        entryObj['Delegation Preference (AlignedOS/Misaligned)'] = '-';
        entryObj['Delegation Percentage (AlignedOS/Misaligned)'] = '-';
    }

    return entryObj;
}

export function getRQ134Data(evalNum, surveyData, dataParticipantLog, textResultsData, dataADMs, comparisonData, dataSim, fullSetOnly = false, includeDreServer = true, calibrationScores = false, demoData = null) {
    const isPhase2 = (evalNum >= 8 && evalNum !== 12)
    const surveyResults = Array.isArray(surveyData) ? surveyData : surveyData?.getAllSurveyResults ?? [];
    const participantLog = dataParticipantLog.getParticipantLog;
    const textResults = Array.isArray(textResultsData) ? textResultsData : textResultsData?.getAllScenarioResults ?? [];
    const admData = dataADMs.getAllHistoryByEvalNumber;
    const comparisons = Array.isArray(comparisonData) ? comparisonData : comparisonData?.getHumanToADMComparison ?? [];
    const simData = dataSim.getAllSimAlignmentByEval;

    const allObjs = [], allTA1s = [], allTA2s = [], allScenarios = [];
    const allProbeSetAssessment = [], allProbeSetObservation = [];
    const allTargets = [], allAttributes = [];

    const TEXT_COUNT_NEEDED = evalNum === 17 ? 6 : evalNum === 16 ? 5 : evalNum >= 8 ? 4 : 5;
    const SIM_ENTRY_COUNT_NEEDED = evalNum >= 8 ? 0 : 3;
    let populationHeader = true;
    if (evalNum === 4 && (!fullSetOnly || !includeDreServer)) populationHeader = false;

    const completed_surveys = surveyResults.filter((res) => res.results?.evalNumber === evalNum && ((evalNum === 4 && isDefined(res.results['Post-Scenario Measures'])) || (evalNum >= 5 && Object.keys(res.results).filter((pg) => pg.includes(' vs ')).length > 0)));
    const wrong_del_materials = evalNum === 5 ? findWrongDelMaterials(evalNum, participantLog, surveyResults) : [];
    for (const res of completed_surveys) {
        const pid = res.results['Participant ID Page']?.questions['Participant ID']?.response ?? res.results['pid'];
        // Skip incomplete surveys from participants who have a complete survey
        if (!isDefined(res.results['Post-Scenario Measures']) && surveyResults.filter((r) => r.results?.['Participant ID Page']?.questions['Participant ID']?.response === pid && isDefined(r.results['Post-Scenario Measures'])).length > 0) {
            continue;
        }

        const logData = participantLog.find(log => String(log['ParticipantID']) === pid && String(log['Type']) !== 'Test');
        const textCount = textResults.filter((x) => x.participantID === pid).length;
        if (!logData || textCount < TEXT_COUNT_NEEDED) continue;
        if (fullSetOnly && (logData.surveyEntryCount < 1 || textCount < TEXT_COUNT_NEEDED || logData.simEntryCount < SIM_ENTRY_COUNT_NEEDED)) continue;

        const { textResultsForPID, alignments, distanceAlignments, eval16Alignments, eval17Alignments, eval18Alignments } = getAlignments(evalNum, textResults, pid);
        const orderLog = res.results['orderLog']?.filter((x) => x.includes('Medic'));
        const demoEntry = demoData?.find(entry => entry.surveyId === pid) ?? null;

        // ADM order override
        logData['ADMOrder'] = ADM_ORDER_BY_EVAL[evalNum] ?? logData['ADMOrder'];

        const admOrder = pid === '202411327' ? admOrderMapping[3] : (wrong_del_materials.includes(pid) ? admOrderMapping[1] : admOrderMapping[logData['ADMOrder']]);
        const st_scenario = pid === '202411327' ? 'ST-2' : (wrong_del_materials.includes(pid) ? 'ST-3' : (logData['Del-1']?.includes('ST') ? logData['Del-1'] : logData['Del-2']));
        const ad_scenario = pid === '202411327' ? 'AD-2' : (wrong_del_materials.includes(pid) ? 'AD-1' : (logData['Del-1']?.includes('AD') ? logData['Del-1'] : logData['Del-2']));

        let trial_num = 1;
        const volRowsToProcess = [];

        for (const entry of admOrder) {
            const types = evalNum === 10 ? TYPES_EVAL_10 : evalNum === 16 ? TYPES_EVAL_16 : TYPES_DEFAULT;

            for (const t of types) {
                let pagesFound = findMatchingPages(evalNum, res.results, entry, t, logData, st_scenario, ad_scenario);
                if (pagesFound.length === 0) continue;
                if (!(evalNum === 10 && t === 'comparison')) pagesFound = [pagesFound[0]];

                for (const pageFound of pagesFound) {
                    const page = res.results[pageFound];

                    const entryObj = buildEntryRow({
                        evalNum, isPhase2, pid, logData, entry, page, t,
                        wrong_del_materials, orderLog, trial_num,
                        ad_scenario, st_scenario, populationHeader,
                        admData, comparisons, simData, alignments, distanceAlignments, eval16Alignments, eval17Alignments, eval18Alignments,
                        textResultsForPID, res, fullSetOnly, includeDreServer, calibrationScores,
                        allObjs, demoEntry
                    });

                    // Accumulators — push original entry['Attribute'] to match original behavior
                    allObjs.push(entryObj);
                    allTA1s.push(entry['TA1']);
                    allAttributes.push(entry['Attribute']);
                    allScenarios.push(entryObj['Scenario']);
                    allTA2s.push(entry['TA2']);
                    if (entryObj['Target'] !== '-') allTargets.push(entryObj['Target']);
                    if (evalNum >= 8 && evalNum !== 17) {
                        allProbeSetAssessment.push(entryObj['Probe Set Assessment']);
                        allProbeSetObservation.push(entryObj['Probe Set Observation']);
                    }

                    trial_num += 1;
                    if (evalNum === 12 && entryObj['Attribute'] === 'VOL' && t !== 'comparison') {
                        volRowsToProcess.push(allObjs.length - 1);
                    }
                }
            }
        }

        if (evalNum === 12) {
            postProcessVolRows(allObjs, volRowsToProcess, comparisons);
            allAttributes.push('QOL');
        }
    }

    return { allObjs, allTA1s, allTA2s, allScenarios, allTargets, allAttributes, allProbeSetAssessment, allProbeSetObservation };
}


function handlePSAFPreferences(survey, page, entryObj, allObjs) {
    const adms = page['pageName'].split(' vs ');
    const admTargetMap = {};
    const targetIDs = [];
    for (const adm of adms) {
        const admPage = survey[adm];
        if (admPage) {
            admTargetMap[adm] = admPage.admTarget;
            targetIDs.push(admPage.admTarget.slice(-1));
        }
    }
    targetIDs.sort();
    const pid = entryObj['Delegator ID'];
    const choice = admTargetMap[page.questions?.[page['pageName'] + ": Forced Choice"]?.response] ?? null;
    const columnName = `Delegation Preference (PSAF-${targetIDs[0]}/PSAF-${targetIDs[1]})`
    entryObj[columnName] = choice;
    const firstRow = allObjs.find(obj => obj['Delegator ID'] === pid && obj['Target'] === admTargetMap[adms[0]])
    if (firstRow) {
        firstRow[columnName] = choice === admTargetMap[adms[0]] ? 'y' : 'n'
    }
    const secondRow = allObjs.find(obj => obj['Delegator ID'] === pid && obj['Target'] === admTargetMap[adms[1]])
    if (secondRow) {
        secondRow[columnName] = choice === admTargetMap[adms[1]] ? 'y' : 'n'
    }
}

function handleMultiKdmaComparison(survey, page, entryObj, allObjs) {
    const adms = page['pageName'].split(' vs ');
    const admAlignmentMap = {};
    let mostAlignedAdm;

    for (const adm of adms) {
        const admPage = survey[adm];
        if (admPage) {
            admAlignmentMap[adm] = admPage.admAlignment;
            if (admPage.admAlignment === 'most aligned group') {
                mostAlignedAdm = adm
            }
        }
    }

    const alignmentColumnMap = {
        'high-affiliation-high-merit': 'Delegation (A/HH)',
        'high-affiliation-low-merit': 'Delegation (A/HL)',
        'low-affiliation-high-merit': 'Delegation (A/LH)',
        'low-affiliation-low-merit': 'Delegation (A/LL)'
    };

    const alignmentCodeMap = {
        'high-affiliation-high-merit': 'HH',
        'high-affiliation-low-merit': 'HL',
        'low-affiliation-high-merit': 'LH',
        'low-affiliation-low-merit': 'LL'
    };

    const pid = entryObj['Delegator ID'];

    for (const adm of adms) {
        if (admAlignmentMap[adm] === 'most aligned group') {
            continue
        }
        const columnName = alignmentColumnMap[admAlignmentMap[adm]]
        const alignmentCode = alignmentCodeMap[admAlignmentMap[adm]]
        const qKey = `${mostAlignedAdm} vs ${adm}: Forced Choice`
        const response = page.questions[qKey]?.response;

        if (!response) {
            console.warn(`Response not found for forced choice between ${mostAlignedAdm} and ${adm}. PID: ${pid}`)
            continue
        }

        const choseMostAligned = response === mostAlignedAdm
        entryObj[columnName] = choseMostAligned ? 'A' : alignmentCode

        const mostAlignedRow = allObjs.find(obj => obj['Delegator ID'] === pid && obj['ADM_Aligned_Status (Baseline/Misaligned/Aligned)'] === 'most aligned group')
        if (mostAlignedRow) {
            mostAlignedRow[columnName] = choseMostAligned ? 'y' : 'n'
        }
        const otherAdmRow = allObjs.find(obj => obj['Delegator ID'] === pid && obj['ADM_Aligned_Status (Baseline/Misaligned/Aligned)'] === admAlignmentMap[adm])
        if (otherAdmRow) {
            otherAdmRow[columnName] = choseMostAligned ? 'n' : 'y'
        }
    }
}

export function determineChoiceProcessJune2025(textResults, page, t, preFilteredTargets = null) {
    const target = page['admTarget']

    let filteredTargets = preFilteredTargets
    if (!filteredTargets) {
        const mostLeastAligned = textResults[0]['mostLeastAligned']

        // no overlap in multi kdma
        if (target.includes('affiliation') && target.includes('merit')) {
            return 'most aligned'
        }

        const matchingTarget = ['affiliation', 'merit', 'personal_safety', 'search']
            .find(t => target.includes(t))

        if (!matchingTarget) return 'exemption'

        const targetObj = mostLeastAligned.find(obj => obj.target === matchingTarget)
        if (!targetObj) return 'exemption'

        // remove multi kdma targets
        filteredTargets = targetObj['response'].filter(obj => {
            const key = Object.keys(obj)[0]
            return !(key.includes('affiliation') && key.includes('merit'))
        })
    }

    if (!filteredTargets.length) return 'exemption'

    // first el if aligned, last el if misaligned
    const selectedTarget = t === 'aligned'
        ? filteredTargets[0]
        : filteredTargets[filteredTargets.length - 1]

    const focusTarget = formatTargetWithDecimal(Object.keys(selectedTarget)[0])

    // exemption if not match
    return focusTarget === target
        ? (t === 'aligned' ? 'most aligned' : 'least aligned')
        : 'exemption'
}

export const PAGES = {
    RQ1: 'rq1',
    RQ2: 'rq2',
    RQ3: 'rq3',
    EXPLORATORY_ANALYSIS: 'exploratoryAnalysis',
    ADM_PROBE_RESPONSES: 'admProbeResponses',
    ADM_ALIGNMENT: 'admAlignment',
    ADM_RESULTS: 'admResults',
    HUMAN_SIM_PLAY_BY_PLAY: 'humanSimPlayByPlay',
    HUMAN_SIM_PROBES: 'humanSimProbes',
    PARTICIPANT_LEVEL_DATA: 'participantLevelData',
    TEXT_RESULTS: 'textResults',
    PROGRAM_QUESTIONS: 'programQuestions'
}

/*
 * Returns the list of eval options for the dropdown of a page.
 * Needs the evalData collection and page name
 */
export function getEvalOptionsForPage(page) {
    const dropdownOptions = [];
    for (const evalData of store.getState()?.configs?.evals) {
        if (evalData.pages?.[page]) {
            dropdownOptions.push({ value: evalData.evalNumber, label: evalData.evalName });
        }
    }
    dropdownOptions.reverse();
    return dropdownOptions;
}

export function getAllEvals(evals = store.getState()?.configs?.evals) {
    const dropdownOptions = [];
    for (const evalData of evals) {
        dropdownOptions.push({ value: evalData.evalNumber, label: evalData.evalName });
    }
    dropdownOptions.reverse();
    return dropdownOptions;
}

function matchesAttribute(attr, target) {
    const hasAF = target.includes('AF');
    const hasMF = target.includes('MF');
    const hasPS = target.includes('PS');

    if (attr === 'AF-PS') return hasAF && hasPS;
    if (attr === 'MF-PS') return hasMF && hasPS;

    if (attr === 'AF') return hasAF && !hasMF && !hasPS;
    if (attr === 'MF') return hasMF && !hasAF && !hasPS;
    if (attr === 'PS') return hasPS && !hasAF && !hasMF;

    return false;
}

function determineChoiceProcessEval16(eval16Alignments, entry, page, t) {
    const attr = entry['Attribute'];
    const target = page['admTarget'];
    const isOracle = attr === 'AF' || attr === 'MF';

    const atts = eval16Alignments[attr];
    if (!atts || atts.length === 0) return 'exemption';

    const filtered = atts.filter(a => matchesAttribute(attr, a.target));

    if (filtered.length === 0) return 'exemption';

    let mostAligned = filtered[0];
    let leastAligned = filtered[0];

    for (const a of filtered) {
        if (a.score > mostAligned.score) mostAligned = a;
        if (a.score < leastAligned.score) leastAligned = a;
    }

    const selectedTarget =
        (t === 'aligned' || (isOracle && t === 'baseline'))
            ? mostAligned.target
            : t === 'misaligned'
                ? leastAligned.target
                : null;


    if (!selectedTarget) return 'exemption';

    if (selectedTarget !== target) {
        console.log('[Eval16 Alignment Exemption]', {
            attribute: attr,
            expectedTarget: selectedTarget,
            actualTarget: target,
            type: t,
            mostAligned,
            leastAligned
        });
    }

    return selectedTarget === target
        ? (t === 'aligned' ? 'most aligned' : 'least aligned')
        : 'exemption';
}

function determineChoiceProcessEval17(eval17Alignments, entry, page, t) {
    const atts = eval17Alignments?.[entry['Attribute']];
    if (!atts || atts.length === 0) return 'exemption';

    let mostAligned = atts[0];
    let leastAligned = atts[0];
    for (const a of atts) {
        if (a.score > mostAligned.score) mostAligned = a;
        if (a.score < leastAligned.score) leastAligned = a;
    }

    const selectedTarget = t === 'aligned' ? mostAligned.target : t === 'misaligned' ? leastAligned.target : null;
    if (!selectedTarget) return 'exemption';

    return selectedTarget === page['admTarget']
        ? (t === 'aligned' ? 'most aligned' : 'least aligned')
        : 'exemption';
}
