// Fallback for when scenario/demographics uploads can't reach the dashboard server.
// Moderators download the unsent documents as a zip, import them into Mongo by hand,
// then run Repair Alignment on the participant progress page to add ADEPT scores.

import JSZip from 'jszip';
import FileSaver from 'file-saver';

// how long the upload spinner can sit with no successful upload before we give up and offer the zip
export const UPLOAD_STALL_MS = 2 * 60 * 1000;

// waits between attempts, so total attempts = RETRY_DELAYS_MS.length + 1
const RETRY_DELAYS_MS = [2000, 5000, 10000];

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

export const mutateWithRetry = async (mutate, options, delays = RETRY_DELAYS_MS) => {
    let lastError;
    for (let attempt = 0; attempt <= delays.length; attempt++) {
        try {
            return await mutate(options);
        } catch (e) {
            lastError = e;
            console.error(`Upload attempt ${attempt + 1} failed:`, e);
            if (attempt < delays.length) await sleep(delays[attempt]);
        }
    }
    throw lastError;
};

export const buildFallbackZip = async ({
    pid,
    evalNumber,
    evalName,
    scenarioDocs,
    upsertIds,
    demographicsDoc,
    errors,
    expectedTextEntryCount,
}) => {
    const zip = new JSZip();

    // same shape uploadScenarioResults inserts into userScenarioResults (import as a JSON array)
    zip.file('userScenarioResults.json', JSON.stringify(scenarioDocs, null, 2));

    if (demographicsDoc) {
        // same shape uploadDemographics upserts into demographicsData
        zip.file('demographicsData.json', JSON.stringify([demographicsDoc], null, 2));
    }

    const manifest = {
        participantID: pid,
        evalNumber,
        evalName,
        createdAt: new Date().toISOString(),
        scenarioIds: scenarioDocs.map(d => d.scenario_id),
        // these already exist in userScenarioResults (resumed run) and should replace the existing doc rather than be inserted
        replaceExistingScenarioIds: scenarioDocs.map(d => d.scenario_id).filter(id => upsertIds.includes(id)),
        includesDemographics: !!demographicsDoc,
        expectedTextEntryCount,
        errors,
        instructions: [
            'Before importing, check that none of scenarioIds already exist in userScenarioResults for this participant (an upload or a scoring call may have finished after this zip was made). Skip any that do.',
            'Import userScenarioResults.json into the userScenarioResults collection (Compass "Import JSON", or mongoimport --jsonArray). Replace, rather than insert, any doc listed in replaceExistingScenarioIds.',
            'If present, import demographicsData.json into demographicsData (upsert on surveyId).',
            'Set textEntryCount on this participant\'s participantLog entry to expectedTextEntryCount.',
            'Run Repair Alignment for this participant on the participant progress page to add ADEPT scores.',
        ],
    };
    zip.file('manifest.json', JSON.stringify(manifest, null, 2));

    const blob = await zip.generateAsync({ type: 'blob' });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    FileSaver.saveAs(blob, `pid_${pid}_eval${evalNumber}_unsent_${stamp}.zip`);
};
