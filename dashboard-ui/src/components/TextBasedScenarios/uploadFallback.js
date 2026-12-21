// Fallback for when scenario/demographics uploads can't reach the dashboard server.
// Moderators download the unsent documents as a zip, import them into Mongo by hand,
// then run Repair Alignment on the participant progress page to add ADEPT scores.

import JSZip from 'jszip';
import FileSaver from 'file-saver';

// how long the upload spinner can sit with no successful upload before we give up and offer the zip
export const UPLOAD_STALL_MS = 2 * 60 * 1000;

// waits between attempts, so total attempts = RETRY_DELAYS_MS.length + 1
const RETRY_DELAYS_MS = [2000, 5000, 10000];

// per-attempt limit on dashboard-server calls so a hung server (vs. an unreachable one) still fails over.
// these only apply to our graphql server, not ADEPT
export const UPLOAD_ATTEMPT_TIMEOUT_MS = 30 * 1000;
export const TIMESTAMP_TIMEOUT_MS = 10 * 1000;

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// Apollo's HttpLink swallows AbortError, so an aborted mutate() promise never settles.
// We abort the fetch (so a late server response can't land after we've moved on) and reject on our own.
export const mutateWithTimeout = (mutate, options = {}, ms = UPLOAD_ATTEMPT_TIMEOUT_MS) => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => {
            if (controller) controller.abort();
            reject(new Error(`Request timed out after ${ms / 1000}s`));
        }, ms);
    });
    const opts = controller
        ? { ...options, context: { ...options.context, fetchOptions: { ...options.context?.fetchOptions, signal: controller.signal } } }
        : options;
    return Promise.race([mutate(opts), timeout]).finally(() => clearTimeout(timer));
};

export const mutateWithRetry = async (mutate, options, delays = RETRY_DELAYS_MS, timeoutMs = UPLOAD_ATTEMPT_TIMEOUT_MS) => {
    let lastError;
    for (let attempt = 0; attempt <= delays.length; attempt++) {
        try {
            return await mutateWithTimeout(mutate, options, timeoutMs);
        } catch (e) {
            lastError = e;
            console.error(`Upload attempt ${attempt + 1} failed:`, e);
            if (attempt < delays.length) await sleep(delays[attempt]);
        }
    }
    throw lastError;
};

// No quotes in the commands: they'd show up escaped in manifest.json and break when copied.
// mongoimport prompts for the password. Merging on the upsert fields matches what the server does,
// so docs that already made it to the database are updated instead of duplicated.
const importCommand = (collection, upsertFields) =>
    `mongoimport --host localhost --port 27030 --username MONGO_USERNAME --authenticationDatabase dashboard --db dashboard --collection ${collection} --file ${collection}.json --jsonArray --mode merge --upsertFields ${upsertFields}`;

const buildInstructions = (hasDemographics, replaceIds) => {
    const steps = [
        'Upload the scenarios with ONE of these options:',
        `Option A - command line, from the unzipped folder (replace MONGO_USERNAME, and the host/port if needed): ${importCommand('userScenarioResults', 'participantID,scenario_id,evalNumber')}`,
        `Option B - MongoDB Compass: open dashboard > userScenarioResults, click Add Data > Import JSON or CSV file, and select userScenarioResults.json.${replaceIds.length > 0 ? ` First delete this participant's existing documents for: ${replaceIds.join(', ')}.` : ''}`,
    ];
    if (hasDemographics) {
        steps.push(`This zip also includes demographics data. Import demographicsData.json into the demographicsData collection the same way, in Compass or with: ${importCommand('demographicsData', 'surveyId')}`);
    }
    steps.push('REMINDER: after uploading, run Repair Alignment for this participant on the participant progress page to add ADEPT scores.');
    return steps;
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

    const replaceExistingScenarioIds = scenarioDocs.map(d => d.scenario_id).filter(id => upsertIds.includes(id));

    const manifest = {
        participantID: pid,
        evalNumber,
        evalName,
        createdAt: new Date().toISOString(),
        scenarioIds: scenarioDocs.map(d => d.scenario_id),
        // these already exist in userScenarioResults (resumed run) and should replace the existing doc rather than be inserted
        replaceExistingScenarioIds,
        includesDemographics: !!demographicsDoc,
        expectedTextEntryCount,
        errors,
        instructions: buildInstructions(!!demographicsDoc, replaceExistingScenarioIds),
    };
    zip.file('manifest.json', JSON.stringify(manifest, null, 2));

    const blob = await zip.generateAsync({ type: 'blob' });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    FileSaver.saveAs(blob, `pid_${pid}_eval${evalNumber}_unsent_${stamp}.zip`);
};
