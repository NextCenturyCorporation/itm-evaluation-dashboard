// addNewParticipantToLog is open to the public so this file just validates what get sent to it
// only accepts known/expected fields. 
// We build the document on the server side. This is to counter act cyber attacking my poor defensless endpoint
const { GraphQLError } = require('graphql')

//keep this map up to date with the dashboard side when a new eval is added
const EVAL_NAME_TO_NUMBER = {
    'Phase 2 UK Evaluation': 19,
    'Phase 2 Canada Evaluation': 18,
    'Phase 2 June 2026 Evaluation': 17,
    'Phase 2 April 2026 Evaluation': 16,
    'Phase 2 February 2026 Evaluation': 15,
    'Phase 2 October 2025 Collaboration': 13,
    'Eval 12 UK Phase 1': 12,
    'Phase 2 September 2025 Collaboration': 10,
    'Phase 2 July 2025 Collaboration': 9,
    'Phase 2 June 2025 Collaboration': 8,
    'phase1': 5
}

const SELF_ENROLL_TYPES = ['Online', 'emailParticipant', 'Test']

const intIn = (lo, hi) => v => Number.isInteger(v) && v >= lo && v <= hi
const textScenarios = (keys, check) => Object.fromEntries(keys.map(k => [`${k}-text-scenario`, check]))
const phase1Set = v => typeof v === 'string' && /^(AD|ST)-[1-3]$/.test(v)

// Scenario-assignment fields each eval's participantData function in config.js produces.
const SCENARIO_FIELDS = {
    5: { 'Text-1': phase1Set, 'Text-2': phase1Set, 'Sim-1': phase1Set, 'Sim-2': phase1Set, 'Del-1': phase1Set, 'Del-2': phase1Set, ADMOrder: intIn(1, 4) },
    8: textScenarios(['AF', 'MF', 'PS', 'SS'], intIn(1, 3)),
    9: textScenarios(['AF', 'MF', 'PS', 'SS'], intIn(1, 3)),
    10: { ...textScenarios(['AF', 'MF', 'PS'], intIn(1, 3)), 'PS-AF-text-scenario': intIn(1, 2) },
    15: textScenarios(['AF', 'MF', 'PS', 'SS'], intIn(1, 2)),
    16: textScenarios(['AF', 'MF', 'PS', 'SS'], intIn(2, 2)),
}

// Sent by the client but always overwritten by the server, so their values are ignored.
const SERVER_SET_FIELDS = ['ParticipantID', 'evalNum', 'claimed', 'simEntryCount', 'surveyEntryCount', 'textEntryCount', 'timestamp']

const BCRYPT_HASH = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/
const EXTERNAL_ID = /^[\w.@-]{1,128}$/

const reject = message => { throw new GraphQLError(message, { extensions: { code: '400' } }) }

async function currentTextEvalNumber(db) {
    const config = await db.collection('surveyVersion').findOne({}, { projection: { textScenarios: 1 } })
    const evalNum = EVAL_NAME_TO_NUMBER[config?.textScenarios]
    if (evalNum == null) {
        throw new GraphQLError('The current evaluation is not configured.', { extensions: { code: '500' } })
    }
    return evalNum
}

function optionalExternalId(value, field) {
    if (value == null || value === '') return null
    if (typeof value !== 'string' || !EXTERNAL_ID.test(value)) reject(`Invalid ${field}`)
    return value
}

async function buildParticipantLogEntry(db, participantData) {
    if (!participantData || typeof participantData !== 'object' || Array.isArray(participantData)) {
        reject('participantData must be an object')
    }
    const evalNum = await currentTextEvalNumber(db)

    // A client that asks for another eval is either stale or forging; either way it is refused.
    if (participantData.evalNum != null && Number(participantData.evalNum) !== evalNum) {
        reject('evalNum does not match the current evaluation')
    }

    if (!SELF_ENROLL_TYPES.includes(participantData.Type)) reject('Invalid Type')
    if (typeof participantData.hashedEmail !== 'string' || !BCRYPT_HASH.test(participantData.hashedEmail)) {
        reject('Invalid hashedEmail')
    }

    const scenarioFields = SCENARIO_FIELDS[evalNum] || {}
    const known = new Set(['Type', 'hashedEmail', 'prolificId', 'contactId', ...SERVER_SET_FIELDS, ...Object.keys(scenarioFields)])
    const unknown = Object.keys(participantData).filter(key => !known.has(key))
    if (unknown.length) reject(`Field not allowed: ${unknown.join(', ')}`)

    const entry = {
        Type: participantData.Type,
        prolificId: optionalExternalId(participantData.prolificId, 'prolificId'),
        contactId: optionalExternalId(participantData.contactId, 'contactId'),
        claimed: true,
        simEntryCount: 0,
        surveyEntryCount: 0,
        textEntryCount: 0,
        hashedEmail: participantData.hashedEmail,
        evalNum,
    }
    for (const [key, isValid] of Object.entries(scenarioFields)) {
        if (!(key in participantData)) continue
        if (!isValid(participantData[key])) reject(`Invalid ${key}`)
        entry[key] = participantData[key]
    }
    return entry
}

module.exports = { buildParticipantLogEntry, EVAL_NAME_TO_NUMBER, SELF_ENROLL_TYPES }
