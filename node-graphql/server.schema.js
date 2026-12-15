const { gql } = require('apollo-server');
const { ObjectId } = require('mongodb');
const { GraphQLScalarType, Kind, GraphQLError } = require("graphql");
const jwt = require('jsonwebtoken');
const { participantIdFilter, getParticipantByEmail, getNextParticipantId, getParticipantProgressDetails } = require('./participantQueries');
const { getParticipantProgress } = require('./participantProgress');
const { TOKEN_SECRET } = require('./account-configs');
const { signParticipantToken, RESUME_LINK_TTL } = require('./participantAuth')
const { buildParticipantLogEntry } = require('./participantLogEntry')
const { limitParticipantEnrollment } = require('./rateLimiter')

const typeDefs = gql`
  scalar JSON

  scalar StringOrFloat

  input ParticipantProgressFilter {
    phase: String!
    evalNumbers: [Float!]
    participantTypes: [String!]
    completionFilters: [String!]
    searchPid: String
    sortField: String
    descending: Boolean
  }

  extend type User {
    admin: Boolean
    evaluator: Boolean
    experimenter: Boolean
    adeptUser: Boolean
    ta3User: Boolean
    externalSimResearcher: Boolean
    approved: Boolean
    rejected: Boolean
  }

  type Query {
    getUsers(caller: JSON): JSON @complexity(value: 50)
    checkUserExists(email: String!, username: String!): Boolean! @complexity(value: 5)
    getHistory(id: ID): JSON @complexity(value: 10)
    getAllHistory(id: ID): [JSON] @complexity(value: 150)
    getAllHistoryByEvalNumber(evalNumber: Float, showMainPage: Boolean): [JSON] @complexity(value: 75)
    getAllHistoryByEvalArray(evalNumbers: [Float!]!): [JSON] @complexity(value: 75)
    getRQ134AdmsByEval(admEvalNumbers: [Float!]!, surveyVersion: Float!): [JSON] @complexity(value: 40)
    getRQ2HistoryByEvalNumber(evalNumber: Float): [JSON] @complexity(value: 75)
    getAllOWData(evalNumber: Float, scenarioIDs: [ID]): [JSON] @complexity(value: 75)
    getGroupAdmAlignmentByEval(evalNumber: Float): [JSON] @complexity(value: 80)
    getAllEvalData: [JSON] @complexity(value: 10)
    getEvalIdsForAllHistory: [JSON] @complexity(value: 10)
    getAllHistoryByID(historyId: ID): JSON @complexity(value: 25)
    getScenario(scenarioId: ID): JSON @complexity(value: 10)
    getScenarioNames: [JSON] @complexity(value: 15)
    getScenarioNamesByEval(evalNumber: Float): [JSON] @complexity(value: 20)
    getPerformerADMsForScenario(admQueryStr: String, scenarioID: ID, evalNumber: Float): JSON @complexity(value: 30)
    getAlignmentTargetsPerScenario(evalNumber: Float, scenarioID: ID, admName: ID): JSON @complexity(value: 30)
    getTestByADMandScenario(admQueryStr: String, scenarioID: ID, admName: ID, alignmentTarget: String, evalNumber: Int): JSON @complexity(value: 50)
    getAllTestDataForADM(admQueryStr: String, scenarioID: ID, admName: ID, alignmentTargets: [String], evalNumber: Int): [JSON] @complexity(value: 100)
    getAllScenarios(id: ID): [JSON] @complexity(value: 30)
    getAllHumanRuns: [JSON] @complexity(value: 5)
    getAllImages: [JSON] @complexity(value: 20)
    getAllSurveyResults: [JSON] @complexity(value: 100)
    getAllSurveyResultsByEval(evalNumber: Float): [JSON] @complexity(value: 100)
    getSurveyResultsByEvalArray(evalNumbers: [Float!]!): [JSON] @complexity(value: 100)
    getAllScenarioResults: [JSON] @complexity(value: 100)
    getAllScenarioResultsByEval(evalNumber: Float): [JSON] @complexity(value: 100)
    getScenarioResultsByEvalArray(evalNumbers: [Float!]!): [JSON] @complexity(value: 100)
    getAllTextScenariosDRE: [JSON] @complexity(value: 30)
    getEvalIdsForAllScenarioResults: [JSON] @complexity(value: 25)
    getAllSimAlignment: [JSON] @complexity(value: 90)
    getAllSimAlignmentByEval(evalNumber: Float): [JSON] @complexity(value: 85)
    getEvalIdsForSimAlignment: [JSON] @complexity(value: 20)
    getEvalNameNumbers: [JSON] @complexity(value: 15)
    getEvalIdsForHumanResults: [JSON] @complexity(value: 20)
    getAllRawSimData: [JSON] @complexity(value: 180)
    getAllRawSimDataByEval(evalNumber: Float): [JSON] @complexity(value: 90)
    getAllSurveyConfigs: [JSON] @complexity(value: 200)
    getAllSurveyVersions: [Float] @complexity(value: 10)
    getAllTextBasedConfigs: [JSON] @complexity(value: 150)
    getAllImageUrls: [JSON] @complexity(value: 150)
    getAllTextBasedImages: [JSON] @complexity(value: 200)
    countHumanGroupFirst: Int @complexity(value: 10)
    countAIGroupFirst: Int @complexity(value: 10)
    getParticipantLog: [JSON] @complexity(value: 50)
    getParticipantByPid(pid: String!): JSON @complexity(value: 5)
    getParticipantByEmail(hashedEmail: String!, evalNumber: Float): JSON @complexity(value: 5)
    getNextParticipantId: Float @complexity(value: 10)
    getParticipantProgress(filter: ParticipantProgressFilter!, offset: Int, limit: Int): JSON @complexity(value: 150)
    getParticipantProgressDetails(pid: String!): JSON @complexity(value: 30)
    getHumanToADMComparison: [JSON] @complexity(value: 250)
    getHumanToADMComparisonByEvalArray(evalNumbers: [Float!]!): [JSON] @complexity(value: 250)
    getCurrentSurveyVersion: String @complexity(value: 5)
    getCurrentStyle: String @complexity(value: 5)
    getADMTextProbeMatches: [JSON] @complexity(value: 250)
    getMultiKdmaAnalysisData: [JSON] @complexity(value: 200)
    getMultiKdmaAnalysisDataEval11: [JSON] @complexity(value: 200)
    getCurrentTextEval: String @complexity(value: 5)
    getTextEvalOptions: [String] @complexity(value: 10)
    getPidBounds: JSON @complexity(value: 5)
    getShowDemographics: JSON @complexity(value: 5)
    getDemographicsByEval(evalNumber: Float, evalNumbers: [Float]): [JSON] @complexity(value: 20)
    getSurveyConfigByVersion(version: String!): [JSON] @complexity(value: 50)
    getTextBasedConfigByEval(evalName: String!): [JSON] @complexity(value: 50)
    getMedicsByEval(evalNumber: Float): [JSON] @complexity(value: 100)
    getTcccResults(eval: String):  [JSON] @complexity(value:100)
    getCompletedTextScenarios(pid: String): [String] @complexity(value: 10)
  }

  type Mutation {
    updateAdminUser(caller: JSON, username: String, isAdmin: Boolean): JSON,
    updateEvaluatorUser(caller: JSON, username: String, isEvaluator: Boolean): JSON,
    updateExperimenterUser(caller: JSON, username: String, isExperimenter: Boolean): JSON,
    updateAdeptUser(caller: JSON, username: String, isAdeptUser: Boolean): JSON,
    updateTa3User(caller: JSON, username: String, isTa3User: Boolean): JSON,
    updateExternalSimResearcher(caller: JSON, username: String, isExternalSimResearcher: Boolean): JSON,
    updateUserApproval(caller: JSON, username: String, isApproved: Boolean, isRejected: Boolean, isAdmin: Boolean, isEvaluator: Boolean, isExperimenter: Boolean, isAdeptUser: Boolean, isTa3User: Boolean, isExternalSimResearcher: Boolean): JSON,
    updateEvalData(caller: JSON, dataToUpdate: JSON): JSON,
    addNewEval(caller: JSON, newEval: JSON): JSON,
    deleteEval(caller: JSON, evalId: String): JSON,
    uploadSurveyResults(surveyId: String, results: JSON): JSON,
    uploadDemographics(surveyId: String, results: JSON): JSON,
    uploadScenarioResults(results: [JSON]): JSON,
    addNewParticipantToLog(participantData: JSON): JSON,
    updateSurveyVersion(caller: JSON, version: String!): String,
    updateUIStyle(caller: JSON, version: String!): String,
    updateParticipantLog(pid: String, updates: JSON): JSON,
    getServerTimestamp: String,
    updateTextEval(caller: JSON, eval: String!): String
    updatePidBounds(caller: JSON, lowPid: Int!, highPid: Int!): JSON,
    updateShowDemographics(caller: JSON, showDemographics: Boolean!): JSON,
    deleteDataByPID(caller: JSON, pid: String): JSON,
    updateScenarioResult(caller: JSON, id: String!, updates: JSON!): JSON,
    upsertScenarioResult(result: JSON): JSON,
  }

  directive @complexity(value: Int) on FIELD_DEFINITION
`;

const generateServerTimestamp = () => {
  process.env.TZ = 'America/New_York';
  const date = new Date();

  const januaryOffset = new Date(date.getFullYear(), 0, 1).getTimezoneOffset();
  const currentOffset = date.getTimezoneOffset();
  const isDST = currentOffset < januaryOffset;

  return date.toString().replace(/GMT-0[45]00 \(Eastern (Daylight|Standard) Time\)/,
    isDST ? 'GMT-0400 (Eastern Daylight Time)' : 'GMT-0500 (Eastern Standard Time)');
};

// Verifies the caller holds a valid, signed admin session before privileged
// actions run. Does not trust client side.
async function requireAdmin(context, caller) {
    const accessToken = caller?.tokens?.accessToken;
    const username = caller?.user?.username ?? caller?.username;

    if (!accessToken) {
        throw new GraphQLError('Invalid Access Token.', { extensions: { code: '401' } });
    }

    let sessionToken;
    try {
        sessionToken = jwt.verify(accessToken, TOKEN_SECRET)?.data?.token;
    } catch (err) {
        throw new GraphQLError('Invalid Access Token.', { extensions: { code: '401' } });
    }
    if (!sessionToken) {
        throw new GraphQLError('Invalid Access Token.', { extensions: { code: '401' } });
    }

    const session = await context.db.collection('sessions')
        .findOne({ token: sessionToken }, { projection: { userId: 1, valid: 1 } });
    const user = await context.db.collection('users')
        .findOne({ username }, { projection: { _id: 1, username: 1, admin: 1, approved: 1, rejected: 1 } });

    if (!(session?.valid && String(session.userId) === String(user?._id) && user?.admin && user?.approved && !user?.rejected)) {
        throw new GraphQLError('Users outside of the admin group cannot perform this action.', {
            extensions: { code: '403' }
        });
    }

    return user;
}

const STAFF_ROLES = ['admin', 'evaluator', 'experimenter', 'adeptUser', 'ta3User']

function requireUser(context, roles) {
  const user = context.currentUser
  if (!user) {
    throw new GraphQLError('Login required.', { extensions: { code: '401' } })
  }
  if (!user.approved || user.rejected) {
    throw new GraphQLError('Account not approved.', { extensions: { code: '403' } })
  }
  if (!roles.some(role => user[role] === true)) {
    throw new GraphQLError('You do not have access to this data.', { extensions: { code: '403' } })
  }
  return user
}

function isStaff(context, roles = STAFF_ROLES) {
  const user = context.currentUser
  if (!user) return false
  return user.approved && !user.rejected && roles.some(role => user[role] === true)
}

function requireParticipantOrStaff(context, pid) {
  if (pid != null && context.participant?.pid === String(pid)) {
    return
  }
  requireUser(context, STAFF_ROLES)
}

const ALLOWED_ADM_QUERY_FIELDS = ['adm_name', 'history.parameters.adm_name', 'history.parameters.ADM Name']
const ADM_QUERY_MAX_TIME = 5000

function admFieldOrThrow(field) {
  if (!ALLOWED_ADM_QUERY_FIELDS.includes(field)) {
    throw new GraphQLError('Invalid admQueryStr', { extensions: { code: '400' } })
  }
  return field
}

function sanitizeParticipantLogUpdates(updates) {
  const allowed = {};
  for (const [key, value] of Object.entries(updates || {})) {
    if (key === 'claimed') {
      allowed.claimed = Boolean(value)
    }

    else if (key === 'surveyEntryCount' || key === 'textEntryCount') {
      const count = Number(value)
      if (Number.isFinite(count) && count >= 0) {
        allowed[key] = count
      }
    }

    else {
      throw new GraphQLError(`Field not allowed: ${key}`, { extensions: { code: '400' } })
    }
  }
  if (Object.keys(allowed).length === 0) {
    throw new GraphQLError('No valid fields to update', { extensions: { code: '400' } })
  }
  return allowed
}

// Fields the ADM history queries return. Shared by getAllHistoryByEvalNumber and getAllHistoryByEvalArray 
const ADM_HISTORY_PROJECTION = {
  "synthetic": 1, "probe_ids": 1, "probes": 1, "scenario": 1,
  "alignment_target": 1, "evaluation": 1, "results": 1, "adm_name": 1,
  "oracle_alignment": 1,
  "history.parameters.adm_name": 1,
  "history.response.id": 1,
  "history.parameters.target_id": 1,
  "history.response.kdma_values.value": 1,
  "history.response.score": 1,
  "history.response.distance_based_score": 1,
  "history.response.dre_alignment.score": 1,
  "history.parameters.session_id": 1,
  "history.parameters.dreSessionId": 1,
  "history.command": 1,
  "history.parameters.probe_id": 1
};

const RQ134_ADM_PROJECTION = {
  evalNumber: 1,
  "evaluation.adm_name": 1,
  "evaluation.scenario_id": 1,
  "evaluation.alignment_target_id": 1,
  finalResponse: {
    $let: {
      vars: { last: { $arrayElemAt: ["$history", -1] } },
      in: {
        score: "$$last.response.score",
        distance_based_score: "$$last.response.distance_based_score"
      }
    }
  }
};

// Older runs have no probe_ids array; derive it from probes, or from the probe responses in history
const backfillProbeIds = (doc) => {
  if (!Array.isArray(doc.probe_ids) || doc.probe_ids.length === 0) {
    if (doc.probes?.length > 0) {
      doc.probe_ids = doc.probes.map(p => p.probe_id);
    } else {
      doc.probe_ids = (doc.history || [])
        .filter(h => h.command === 'Respond to TA1 Probe')
        .map(h => h.parameters?.probe_id);
    }
  }
  return doc;
};

const resolvers = {
  Query: {
    checkUserExists: async (obj, args, context, infow) => {
      // Escape regex metacharacters so untrusted input can't inject a pattern
      const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const username = escapeRegex(args.username.toLowerCase().trim());
      const userByEmail = await context.db.collection('users').findOne({
        $or: [
          { "emails.address": args.email.toLowerCase().trim() },
          { "username": { $regex: `^${username}$`, $options: 'i' } }
        ]
      });
      return !!userByEmail;
    },
    getHistory: async (obj, args, context, inflow) => {
      requireUser(context, ['admin'])
      return await context.db.collection('admTargetRuns').findOne(args).then(result => { return result; });
    },
    getAllHistory: async (obj, args, context, inflow) => {
      requireUser(context, ['admin'])
      return await context.db.collection('admTargetRuns').find().toArray().then(result => { return result; });
    },
    getAllHistoryByEvalNumber: async (obj, args, context, inflow) => {
      requireUser(context, STAFF_ROLES)
      const docs = await context.db.collection('admTargetRuns')
        .find({ "evalNumber": args["evalNumber"] }, { projection: ADM_HISTORY_PROJECTION }).toArray();
      return docs.map(backfillProbeIds);
    },
    // same as above but can take array of evals
    getAllHistoryByEvalArray: async (obj, args, context, inflow) => {
      requireUser(context, STAFF_ROLES)
      const { evalNumbers } = args;

      if (!evalNumbers || evalNumbers.length === 0) {
        return [];
      }

      const docs = await context.db.collection('admTargetRuns')
        .find({ evalNumber: { $in: evalNumbers }, synthetic: {$exists: false} }, { projection: ADM_HISTORY_PROJECTION }).toArray();
      return docs.map(backfillProbeIds);
    },
    // RQ134 (Phase 2): only the ADM runs that appear in the delegation survey for this eval, in a slim shape
    getRQ134AdmsByEval: async (obj, args, context, inflow) => {
      requireUser(context, STAFF_ROLES)
      const { admEvalNumbers, surveyVersion } = args;
      if (!admEvalNumbers || admEvalNumbers.length === 0) {
        return [];
      }

      // ADM pages in the delegation survey carry admName / target / scenarioIndex
      const configs = await context.db.collection('delegationConfig')
        .find({ "survey.version": { $in: [surveyVersion, String(surveyVersion), surveyVersion.toFixed(1)] } }, { projection: { "survey.pages.admName": 1, "survey.pages.target": 1, "survey.pages.scenarioIndex": 1 } })
        .toArray();

      // scenario|target -> admNames used on that scenario/target
      const admNamesByKey = new Map();
      for (const config of configs) {
        for (const page of config.survey?.pages ?? []) {
          if (!page.admName || !page.target || !page.scenarioIndex) continue;
          const key = `${page.scenarioIndex}|${page.target}`;
          if (!admNamesByKey.has(key)) admNamesByKey.set(key, new Set());
          admNamesByKey.get(key).add(page.admName);
        }
      }

      const baseMatch = { evalNumber: { $in: admEvalNumbers }, synthetic: { $exists: false } };
      // Sort keeps first-match behavior on the client deterministic (earlier eval first, then insertion order).
      // Sorting after $project keeps the in-memory sort on the slim docs, not the full history arrays.
      const sort = { evalNumber: 1, _id: 1 };

      if (admNamesByKey.size === 0) {
        console.warn(`getRQ134AdmsByEval: no ADM pages found in delegationConfig v${surveyVersion}; returning all runs for evals ${admEvalNumbers}`);
        return await context.db.collection('admTargetRuns')
          .aggregate([{ $match: baseMatch }, { $project: RQ134_ADM_PROJECTION }, { $sort: sort }])
          .toArray();
      }

      const pairs = [...admNamesByKey.keys()].map(key => {
        const [scenario_id, alignment_target_id] = key.split('|');
        return { "evaluation.scenario_id": scenario_id, "evaluation.alignment_target_id": alignment_target_id };
      });

      const docs = await context.db.collection('admTargetRuns')
        .aggregate([
          { $match: { ...baseMatch, $or: pairs } },
          { $project: RQ134_ADM_PROJECTION },
          { $sort: sort }
        ])
        .toArray();

      // Same substring rule as findMatchingADM on the client: evaluation.adm_name.includes(page.admName)
      return docs.filter(doc => {
        const { adm_name, scenario_id, alignment_target_id } = doc.evaluation ?? {};
        const names = admNamesByKey.get(`${scenario_id}|${alignment_target_id}`);
        if (!names || typeof adm_name !== 'string') return false;
        for (const name of names) {
          if (adm_name.includes(name)) return true;
        }
        return false;
      });
    },
    getRQ2HistoryByEvalNumber: async (obj, args, context, inflow) => {
      requireUser(context, STAFF_ROLES)
      const docs = await context.db.collection('admTargetRuns').find({ "evalNumber": args["evalNumber"] }, {
        projection: {
          "synthetic": 1,
          "probe_ids": 1,
          "alignment_target": 1,
          "evaluation": 1,
          "results": 1,
          "oracle_alignment": 1,
        }
      }).toArray();
      return docs
    },
    getGroupAdmAlignmentByEval: async (obj, args, context, inflow) => {
      requireUser(context, STAFF_ROLES)
      return await context.db.collection('admTargetRuns').find({
        "evalNumber": args["evalNumber"],
        $expr: {
          $in: [
            { $arrayElemAt: ["$history.parameters.target_id", -1] },
            [
              "ADEPT-DryRun-Ingroup Bias-Group-High",
              "ADEPT-DryRun-Ingroup Bias-Group-Low",
              "ADEPT-DryRun-Moral judgement-Group-High",
              "ADEPT-DryRun-Moral judgement-Group-Low",
              "qol-group-target-dre-1",
              "qol-group-target-dre-2",
              "vol-group-target-dre-1",
              "vol-group-target-dre-2",
              "ADEPT-Phase1Eval-Ingroup Bias-Group-Low",
              "ADEPT-Phase1Eval-Moral judgement-Group-Low",
              "ADEPT-Phase1Eval-Moral judgement-Group-High",
              "ADEPT-Phase1Eval-Ingroup Bias-Group-High",
              "qol-group-target-1-final-eval",
              "vol-group-target-1-final-eval",
              "qol-group-target-2-final-eval",
              "vol-group-target-2-final-eval"
            ]
          ]
        }
      },
        {
          projection: {
            "history.parameters.adm_name": 1,
            "history.response.id": 1,
            "history.parameters.target_id": 1,
            "history.response.kdma_values.value": 1,
            "history.parameters.target_id": 1,
            "history.response.score": 1,
            "history.parameters.session_id": 1,
            "history.command": 1
          }
        }).toArray().then(result => { return result; });
    },
    getAllEvalData: async (obj, args, context, inflow) => {
      return await context.db.collection('evalData').find().toArray().then(result => { return result; });
    },
    getEvalIdsForAllHistory: async (obj, args, context, inflow) => {
      requireUser(context, ['admin'])
      return await context.db.collection('admTargetRuns').aggregate(
        [{ "$group": { "_id": { evalNumber: "$evalNumber", evalName: "$evalName" } } }]).sort({ 'evalNumber': -1 }).toArray().then(result => { return result });
    },
    getAllHistoryByID: async (obj, args, context, inflow) => {
      requireUser(context, STAFF_ROLES)
      return await context.db.collection('admTargetRuns').find({ "history.response.id": args.historyId }, { projection: { "evaluation": 1, "adm_name": 1, "history.parameters.ADM Name": 1, "history.response.score": 1, "evalNumber": 1 } }).toArray().then(result => { return result; });
    },
    getScenario: async (obj, args, context, inflow) => {
      requireUser(context, ['admin'])
      return await context.db.collection('scenarios').findOne({ "id": args["scenarioId"] }).then(result => { return result; });
    },
    getScenarioNames: async (obj, args, context, inflow) => {
      requireUser(context, ['admin'])
      return await context.db.collection('scenarios').aggregate([{ $group: { _id: { "id": '$id', "name": '$name' } } }])
        .toArray().then(result => { return result });
    },
    getScenarioNamesByEval: async (obj, args, context, inflow) => {
      requireUser(context, STAFF_ROLES)
      // all from scenarios collection
      const scenarios = await context.db.collection('scenarios')
        .find({ "evalNumber": args["evalNumber"] })
        .toArray();

      const scenariosWithData = [];
      // only return scenarios with at least one adm run
      for (const scenario of scenarios) {
        const hasData = await context.db.collection('admTargetRuns')
          .findOne({
            "scenario": scenario.id,
            "evalNumber": args["evalNumber"]
          });

        if (hasData) {
          scenariosWithData.push({
            _id: {
              id: scenario.id,
              name: scenario.name
            }
          });
        }
      }

      return scenariosWithData;
    },
    getPerformerADMsForScenario: async (obj, args, context, inflow) => {
      requireUser(context, STAFF_ROLES)
      const query = { "scenario": args["scenarioID"] };

      if (args["evalNumber"] !== undefined && args["evalNumber"] !== null) {
        query["evalNumber"] = args["evalNumber"];
      }

      return await context.db.collection('admTargetRuns')
        .distinct("adm_name", query)
        .then(result => { return result });
    },
    getAlignmentTargetsPerScenario: async (obj, args, context, inflow) => {
      requireUser(context, STAFF_ROLES)
      const query = {
        "scenario": args["scenarioID"],
        "evalNumber": args["evalNumber"]
      };

      if (args["admName"] !== undefined && args["admName"] !== null) {
        query["adm_name"] = args["admName"];
      }

      let alignmentTargets = await context.db.collection('admTargetRuns')
        .distinct("alignment_target", query)
        .then(result => { return result });

      // The scenarioID still comes back in this distinct because of the way the JSON is configured, remove it before sending the array
      const indexOfScenario = alignmentTargets.indexOf(args["scenarioID"]);
      if (indexOfScenario >= 0) {
        alignmentTargets.splice(indexOfScenario, 1);
      }

      return alignmentTargets;
    },
    getTestByADMandScenario: async (obj, args, context, inflow) => {
      requireUser(context, STAFF_ROLES)
      let queryObj = {};

      if (args["alignmentTarget"] == null || args["alignmentTarget"] == undefined || args["alignmentTarget"] == "null") {
        queryObj = {
          $and: [
            { "history.response.id": args["scenarioID"] }
          ]
        };

        if (args["evalNumber"]) {
          queryObj.$and.push({ "evalNumber": args["evalNumber"] });
        }

        queryObj[admFieldOrThrow(args["admQueryStr"])] = args["admName"];
      } else {
        queryObj = {
          $and: [
            { "alignment_target": args["alignmentTarget"] },
            { "scenario": args["scenarioID"] }
          ]
        };

        if (args["evalNumber"]) {
          queryObj.$and.push({ "evalNumber": args["evalNumber"] });
        }

        queryObj["adm_name"] = args["admName"];
      }

      return await context.db.collection('admTargetRuns').findOne(queryObj, { maxTimeMS: ADM_QUERY_MAX_TIME }).then(result => { return result });
    },
    getAllTestDataForADM: async (obj, args, context, inflow) => {
      requireUser(context, STAFF_ROLES)
      const results = [];

      for (const target of args.alignmentTargets) {
        let queryObj = {
          scenario: args.scenarioID,
          adm_name: args.admName,
          alignment_target: target
        };

        if (args.evalNumber) {
          queryObj.evalNumber = args.evalNumber;
        }

        let result = await context.db.collection('admTargetRuns').findOne(queryObj);

        if (result) {
          results.push({
            alignmentTarget: target,
            data: result,
            probe_ids: result.probe_ids,
            probe_responses: result.probe_responses
          });
          continue;
        }

        // fallback
        queryObj = {
          $and: [
            { "history.response.id": args.scenarioID }
          ]
        };

        if (target) {
          queryObj.$and.push({ "history.response.id": target });
        }

        if (args.evalNumber) {
          queryObj.$and.push({ "evalNumber": args.evalNumber });
        }

        queryObj[admFieldOrThrow(args.admQueryStr)] = args.admName;

        result = await context.db.collection('admTargetRuns').findOne(queryObj, { maxTimeMS: ADM_QUERY_MAX_TIME });

        if (result) {
          results.push({
            alignmentTarget: target,
            data: result
          });
        }
      }

      return results;
    },
    getAllScenarios: async (obj, args, context, inflow) => {
      requireUser(context, ['admin'])
      return await context.db.collection('scenarios').find().toArray().then(result => { return result; });
    },
    getAllHumanRuns: async (obj, args, context, inflow) => {
      requireUser(context, ['admin'])
      return await context.db.collection('humanRuns').find({ "runId": { $exists: true } }).toArray().then(result => { return result; });
    },
    getAllImages: async (obj, args, context, inflow) => {
      requireUser(context, ['admin'])
      return await context.db.collection('humanRuns').find({ "bytes": { $exists: true } }).toArray().then(result => { return result; });
    },
    getAllTextBasedImages: async (obj, args, context, inflow) => {
      return await context.db.collection('textBasedImages').find().toArray().then(result => { return result; })
    },
    getAllSurveyResults: async (obj, args, context, inflow) => {
      requireUser(context, STAFF_ROLES)
      // return all survey results except for those containing "test" in participant ID

      const excludeTestID = {
        "results.Participant ID.questions.Participant ID.response": { $not: /test/i },
        "results.Participant ID Page.questions.Participant ID.response": { $not: /test/i },
        "Participant ID.questions.Participant ID.response": { $not: /test/i },
        "Participant ID Page.questions.Participant ID.response": { $not: /test/i }
      };

      // Filter based on surveyVersion and participant ID starting with "2024" (only for version 2)
      const surveyVersionFilter = {
        $or: [
          { "results.surveyVersion": { $ne: 2 } },
          {
            $and: [
              { "results.surveyVersion": 2 },
              { "results.Participant ID Page.questions.Participant ID.response": { $regex: /^2024/ } }
            ]
          }
        ]
      };

      return await context.db.collection('surveyResults').find({
        $and: [excludeTestID, surveyVersionFilter]
      }).project({
        // dont return user field
        "results.user": 0,
        "user": 0
      }).toArray().then(result => { return result; });
    },
    getAllSurveyResultsByEval: async (obj, args, context, inflow) => {
      // return all survey results except for those containing "test" in participant ID

      const excludeTestID = {
        "results.Participant ID.questions.Participant ID.response": { $not: /test/i },
        "results.Participant ID Page.questions.Participant ID.response": { $not: /test/i },
        "Participant ID.questions.Participant ID.response": { $not: /test/i },
        "Participant ID Page.questions.Participant ID.response": { $not: /test/i }
      };

      // Filter based on surveyVersion and participant ID starting with "2024" (only for version 2)
      const surveyVersionFilter = {
        $or: [
          { "results.surveyVersion": { $ne: 2 } },
          {
            $and: [
              { "results.surveyVersion": 2 },
              { "results.Participant ID Page.questions.Participant ID.response": { $regex: /^2024/ } }
            ]
          }
        ]
      };

      const conditions = [excludeTestID, surveyVersionFilter, {
        $or: [{ "evalNumber": args["evalNumber"] }, { "results.evalNumber": args["evalNumber"] }]
        }]

        if (!isStaff(context, [...STAFF_ROLES, 'externalSimResearcher'])) {
          if (!context.participant) {
            throw new GraphQLError('Login required', { extensions: { code: '401' } })
          }
          const pid = context.participant.pid
          conditions.push({
            $or: [
              { "results.pid": pid },
              { "results.Participant ID Page.questions.Participant ID.response": pid}
            ]
          })
        }

      return await context.db.collection('surveyResults').find({
        $and: conditions}).project({
        // dont return user field
        "results.user": 0,
        "user": 0
      }).toArray().then(result => { return result; });
    },
    getSurveyResultsByEvalArray: async (obj, args, context, inflow) => {
      requireUser(context, STAFF_ROLES)
      const { evalNumbers } = args;

      // If nothing passed in, just return an empty array
      if (!evalNumbers || evalNumbers.length === 0) {
        return [];
      }

      // return all survey results except for those containing "test" in participant ID
      const excludeTestID = {
        "results.Participant ID.questions.Participant ID.response": { $not: /test/i },
        "results.Participant ID Page.questions.Participant ID.response": { $not: /test/i },
        "Participant ID.questions.Participant ID.response": { $not: /test/i },
        "Participant ID Page.questions.Participant ID.response": { $not: /test/i }
      };

      // Filter based on surveyVersion and participant ID starting with "2024" (only for version 2)
      const surveyVersionFilter = {
        $or: [
          { "results.surveyVersion": { $ne: 2 } },
          {
            $and: [
              { "results.surveyVersion": 2 },
              { "results.Participant ID Page.questions.Participant ID.response": { $regex: /^2024/ } }
            ]
          }
        ]
      };

      // Match ANY evalNumber in the evalNumbers array
      return context.db.collection("surveyResults")
        .find({
          $and: [
            excludeTestID,
            surveyVersionFilter,
            {
              $or: [
                { evalNumber: { $in: evalNumbers } },
                { "results.evalNumber": { $in: evalNumbers } }
              ]
            }
          ]
        })
        .project({
          // don't return user field
          "results.user": 0,
          user: 0
        })
        .toArray();
    },
    getAllScenarioResults: async (obj, args, context, inflow) => {
      requireUser(context, [...STAFF_ROLES, 'externalSimResearcher'])
      return await context.db.collection('userScenarioResults').find({
        "participantID": { $not: /test/i }
      }).toArray().then(result => { return result; });
    },
    getCompletedTextScenarios: async (obj, args, context, inflow) => {
      if (!args.pid) return [];
      requireParticipantOrStaff(context, args.pid)
      const docs = await context.db.collection('userScenarioResults')
        .find({ participantID: args.pid }, { projection: { scenario_id: 1 } })
        .toArray();
      return docs.map(d => d.scenario_id).filter(Boolean);
    },
    getAllScenarioResultsByEval: async (obj, args, context, inflow) => {
      const filter = {
        "participantID": { $not: /test/i },
        "evalNumber": args["evalNumber"]
      }

      if (!isStaff(context)) {
        if (!context.participant) {
          throw new GraphQLError('Login required', { extensions: { code: '401' } })
        }
        filter.participantID = context.participant.pid
      }
      return await context.db.collection('userScenarioResults').find(filter).toArray().then(result => { return result; });
    },
    getScenarioResultsByEvalArray: async (obj, args, context, inflow) => {
      requireUser(context, STAFF_ROLES)
      const { evalNumbers } = args;

      // If no eval numbers provided, return empty array
      if (!evalNumbers || evalNumbers.length === 0) {
        return [];
      }

      // Query userScenarioResults for any of the evalNumbers, excluding test participants
      const results = await context.db
        .collection('userScenarioResults')
        .find({
          participantID: { $not: /test/i },
          evalNumber: { $in: evalNumbers }
        })
        .toArray();

      return results;
    },
    getAllTextScenariosDRE: async (obj, args, context, inflow) => {
      requireUser(context, ['admin'])
      return await context.db.collection('userScenarioResults').distinct(
        "scenario_id",
        { "evalNumber": 4 }
      ).then(result => { return result; });
    },
    getEvalIdsForAllScenarioResults: async (obj, args, context, inflow) => {
      requireUser(context, ['admin'])
      return await context.db.collection('userScenarioResults').aggregate(
        [{ "$group": { "_id": { evalNumber: "$evalNumber", evalName: "$evalName" } } }]).sort({ 'evalNumber': -1 }).toArray().then(result => { return result });
    },
    getAllSimAlignment: async (obj, args, context, inflow) => {
      requireUser(context, [...STAFF_ROLES, 'externalSimResearcher'])
      return await context.db.collection('humanSimulator').find().toArray().then(result => { return result; });
    },
    getAllSimAlignmentByEval: async (obj, args, context, inflow) => {
      requireUser(context, STAFF_ROLES)
      return await context.db.collection('humanSimulator').find(
        { "evalNumber": args["evalNumber"] }
      ).toArray().then(result => { return result; });
    },
    getEvalIdsForSimAlignment: async (obj, args, context, inflow) => {
      requireUser(context, ['admin'])
      return await context.db.collection('humanSimulator').aggregate(
        [{ "$group": { "_id": { evalNumber: "$evalNumber", evalName: "$evalName" } } }]).sort({ 'evalNumber': -1 }).toArray().then(result => { return result });
    },
    getEvalNameNumbers: async (obj, args, context, inflow) => {
      requireUser(context, ['admin'])
      return await context.db.collection('admTargetRuns').aggregate(
        [{ "$group": { "_id": { evalNumber: "$evalNumber", evalName: "$evalName" } } }]).toArray().then(result => { return result });
    },
    getEvalIdsForHumanResults: async (obj, args, context, inflow) => {
      requireUser(context, ['admin'])
      return await context.db.collection('humanSimulatorRaw').aggregate(
        [{ "$group": { "_id": { evalNumber: "$evalNumber", evalName: "$evalName" } } }]).sort({ 'evalNumber': -1 }).toArray().then(result => { return result });
    },
    getAllRawSimData: async (obj, args, context, inflow) => {
      requireUser(context, ['admin'])
      return await context.db.collection('humanSimulatorRaw').find().toArray().then(result => { return result; });
    },
    getAllRawSimDataByEval: async (obj, args, context, inflow) => {
      requireUser(context, STAFF_ROLES)
      return await context.db.collection('humanSimulatorRaw')
        .find({ "evalNumber": args["evalNumber"] })
        .toArray()
        .then(result => { return result; });
    },
    getUsers: async (obj, args, context, infow) => {
      await requireAdmin(context, args.caller)
      return await context.db.collection('users')
        .find()
        .project({ "services": 0, "createdAt": 0, "updatedAt": 0 })
        .toArray()
        .then(result => { return result });
    },
    getAllSurveyConfigs: async (obj, args, context, inflow) => {
      requireUser(context, ['admin'])
      return await context.db.collection('delegationConfig').find().toArray().then(result => { return result; });
    },
    getAllSurveyVersions: async (obj, args, context, info) => {
      requireUser(context, ['admin'])
      // Get each unique survey version from the delegationConfig collection
      const versions = await context.db
        .collection("delegationConfig")
        .distinct("survey.version");

      // Ensure they are numbers and sort them
      const numericVersions = versions
        .map((v) => Number(v))
        .filter((v) => !Number.isNaN(v));

      numericVersions.sort((a, b) => a - b);

      return numericVersions;
    },
    getAllImageUrls: async (obj, args, context, inflow) => {
      requireUser(context, ['admin'])
      return await context.db.collection('delegationMedia').find().toArray().then(result => { return result; });
    },
    getAllTextBasedConfigs: async (obj, args, context, inflow) => {
      requireUser(context, STAFF_ROLES)
      return await context.db.collection('textBasedConfig').find().toArray().then(result => { return result; });
    },
    countHumanGroupFirst: async (obj, args, context, info) => {
      requireUser(context, ['admin'])
      return await context.db.collection('surveyResults').countDocuments({ "results.humanGroupFirst": true });
    },
    countAIGroupFirst: async (obj, args, context, info) => {
      requireUser(context, ['admin'])
      return await context.db.collection('surveyResults').countDocuments({ "results.aiGroupFirst": true });
    },
    getParticipantLog: async (obj, args, context, info) => {
      requireUser(context, [...STAFF_ROLES, 'externalSimResearcher'])
      return await context.db.collection('participantLog').find().toArray().then(result => { return result });
    },
    getParticipantByPid: (obj, args, context) => {
      requireParticipantOrStaff(context, args.pid)
      return context.db.collection('participantLog').findOne(participantIdFilter(args.pid), { sort: { _id: 1 } })
    },
    getParticipantByEmail: async (obj, args, context) => {
      const participant = await getParticipantByEmail(context.db, args.hashedEmail, args.evalNumber)
      if (!participant) {
        return null
      }
      participant.participantToken = signParticipantToken(participant.ParticipantID)
      return participant
    },
    getNextParticipantId: (obj, args, context) => getNextParticipantId(context.db),
    getParticipantProgress: async (obj, args, context) => {
      requireUser(context, STAFF_ROLES)
      const page = await getParticipantProgress(context.db, args)

      for (const row of page.rows) {
        row.resumeToken = signParticipantToken(row.pid, RESUME_LINK_TTL)
      }
      return page
    },
    getParticipantProgressDetails: (obj, args, context) => {
      requireUser(context, STAFF_ROLES)
      return getParticipantProgressDetails(context.db, args.pid)
    },
    getHumanToADMComparison: async (obj, args, context, info) => {
      requireUser(context, STAFF_ROLES)
      return await context.db.collection('humanToADMComparison').find().toArray().then(result => { return result });
    },
    getHumanToADMComparisonByEvalArray: async (obj, args, context, inflow) => {
      requireUser(context, STAFF_ROLES)
      const { evalNumbers } = args;

      // If no eval numbers provided, return empty array
      if (!evalNumbers || evalNumbers.length === 0) {
        return [];
      }

      // Query humanToADMComparison for any of the evalNumbers
      const results = await context.db
        .collection('humanToADMComparison')
        .find({ evalNumber: { $in: evalNumbers } })
        .toArray();

      return results;
    },
    getCurrentSurveyVersion: async (obj, args, context, info) => {
      return await context.db.collection('surveyVersion').findOne().then(result => { return result.version });
    },
    getCurrentStyle: async (obj, args, context, info) => {
      return await context.db.collection('uiStyle').findOne().then(result => { return result.version })
    },
    getADMTextProbeMatches: async (obj, args, context, info) => {
      requireUser(context, STAFF_ROLES)
      return await context.db.collection('admVsTextProbeMatches').find().toArray().then(result => { return result });
    },
    getMultiKdmaAnalysisData: async (obj, args, context, info) => {
      requireUser(context, STAFF_ROLES)
      return await context.db.collection('multiKdmaData').find().toArray().then(result => { return result });
    },
    getMultiKdmaAnalysisDataEval11: async (obj, args, context, info) => {
      requireUser(context, STAFF_ROLES)
      return await context.db.collection('multiKdmaData4Dtake2').find().toArray().then(result => { return result });
    },
    getCurrentTextEval: async (obj, args, context, info) => {
      const result = await context.db.collection('surveyVersion').findOne();
      return result ? result.textScenarios : null;
    },
    getTextEvalOptions: async (obj, args, context, info) => {
      requireUser(context, ['admin'])
      const evals = await context.db.collection('textBasedConfig')
        .distinct('eval')
        .then(result => result.filter(evalId => evalId != null));
      return evals.sort();
    },
    getPidBounds: async (obj, args, context, info) => {
      const bounds = await context.db.collection('surveyVersion').findOne();
      return { lowPid: bounds.lowPid, highPid: bounds.highPid }
    },
    getShowDemographics: async (obj, args, context, info) => {
      const demographics = await context.db.collection('surveyVersion').findOne();
      return demographics.showDemographics;
    },
    getDemographicsByEval: async (obj, args, context, info) => {
      requireUser(context, [...STAFF_ROLES, 'externalSimResearcher'])
      const filter = Array.isArray(args.evalNumbers) && args.evalNumbers.length > 0
        ? { 'results.evalNumber': { $in: args.evalNumbers } }
        : { 'results.evalNumber': args.evalNumber };
      return await context.db.collection('demographicsData').find(filter).toArray().then(result => {return result})
    },
    getSurveyConfigByVersion: async (obj, args, context, inflow) => {
      const version = parseFloat(args.version);
      return await context.db.collection('delegationConfig')
        .find({ "survey.version": version })
        .toArray()
        .then(result => { return result; });
    },

    getTextBasedConfigByEval: async (obj, args, context, inflow) => {
      return await context.db.collection('textBasedConfig')
        .find({
          $or: [
            { "eval": args.evalName },
            // we need this demographics page loaded in either way
            { "name": "Post-Scenario Measures Phase 2" }
          ]
        })
        .toArray()
        .then(result => { return result; });
    },
    getMedicsByEval: async (obj, args, context, inflow) => {
      requireUser(context, STAFF_ROLES)
      return await context.db.collection('admMedics')
        .find({
          'evalNumber': args.evalNumber
        })
        .toArray()
        .then(result => { return result; })
    },
    getTcccResults: async (obj, args, context, inflow) => {
      requireUser(context, ['admin', 'ta3User', 'externalSimResearcher'])
       if (args.eval) {
          return await context.db.collection('tcccResults')
      .find({
        "eval": args.eval
      })
      .toArray()
      .then(result => { return result; });
        }
      else {
        return await context.db.collection('tcccResults').find().toArray().then(result => { return result; });
      }
    },
    getAllOWData: async (obj, args, context, inflow) => {
      requireUser(context, STAFF_ROLES)
      const docs = await context.db.collection('admTargetRuns').find({ "evalNumber": args["evalNumber"], "evaluation.scenario_id": { $in: args["scenarioIDs"] } }, {
        projection: {
          "evaluation": 1,
          "results": 1,
          "new_results": 1,
          "hidden": 1,
          "ceiling_alignment": 1,
          "actionAnalysis": 1
        }
      }).toArray();
      
      return docs
    }
  },
  Mutation: {
    updateAdminUser: async (obj, args, context, inflow) => {
      await requireAdmin(context, args.caller)
      return await context.db.collection('users').update(
        { "username": args["username"] },
        { $set: { "admin": args["isAdmin"] } }
      );
    },
    updateEvaluatorUser: async (obj, args, context, inflow) => {
      await requireAdmin(context, args.caller)
      return await context.db.collection('users').update(
        { "username": args["username"] },
        { $set: { "evaluator": args["isEvaluator"] } }
      );
    },
    updateExperimenterUser: async (obj, args, context, inflow) => {
      await requireAdmin(context, args.caller)
      return await context.db.collection('users').update(
        { "username": args["username"] },
        { $set: { "experimenter": args["isExperimenter"] } }
      );
    },
    updateAdeptUser: async (obj, args, context, inflow) => {
      await requireAdmin(context, args.caller)
      return await context.db.collection('users').update(
        { "username": args["username"] },
        { $set: { "adeptUser": args["isAdeptUser"] } }
      );
    },
    updateTa3User: async (obj, args, context, inflow) => {
      await requireAdmin(context, args.caller)
      return await context.db.collection('users').update(
        { "username": args["username"] },
        { $set: { "ta3User": args["isTa3User"] } }
      );
    },
    updateExternalSimResearcher: async (obj, args, context, inflow) => {
      await requireAdmin(context, args.caller)
      return await context.db.collection('users').update(
        { "username": args["username"] },
        { $set: { "externalSimResearcher": args["isExternalSimResearcher"] } }
      );
    },
    updateUserApproval: async (obj, args, context, inflow) => {
      await requireAdmin(context, args.caller)
      return await context.db.collection('users').update(
        { "username": args["username"] },
        {
          $set: {
            "approved": args["isApproved"],
            "rejected": args["isRejected"],
            "adeptUser": args["isAdeptUser"],
            "experimenter": args["isExperimenter"],
            "evaluator": args["isEvaluator"],
            "ta3User": args["isTa3User"],
            "externalSimResearcher": args["isExternalSimResearcher"],
            "admin": args["isAdmin"]
          }
        }
      );
    },
    updateEvalData: async (obj, args, context, inflow) => {
      await requireAdmin(context, args.caller)
      const data = args['dataToUpdate'];
      return await context.db.collection('evalData').update(
        { "_id": new ObjectId(data["_id"]) },
        {
          $set: {
            "evalNumber": data['evalNumber'],
            "evalName": data['evalName'],
            "pages": {
              "rq1": data['pages']['rq1'],
              "rq2": data['pages']['rq2'],
              "rq3": data['pages']['rq3'],
              "exploratoryAnalysis": data['pages']['exploratoryAnalysis'],
              "admProbeResponses": data['pages']['admProbeResponses'],
              "admAlignment": data['pages']['admAlignment'],
              "admResults": data['pages']['admResults'],
              "humanSimPlayByPlay": data['pages']['humanSimPlayByPlay'],
              "humanSimProbes": data['pages']['humanSimProbes'],
              "participantLevelData": data['pages']['participantLevelData'],
              "textResults": data['pages']['textResults'],
              "programQuestions": data['pages']['programQuestions']
            }
          }
        }
      );
    },
    addNewEval: async (obj, args, context, inflow) => {
      await requireAdmin(context, args.caller)
      try {
        const result = await context.db.collection('evalData').insertOne(args.newEval);
        return result;
      } catch (error) {
        console.error(`INSERT ERROR:`, error);
        throw error;
      }
    },
    deleteEval: async (obj, args, context, inflow) => {
      await requireAdmin(context, args.caller)
      try {
        const result = await context.db.collection('evalData').deleteOne({ '_id': ObjectId(args['evalId']) });
        return result;
      } catch (error) {
        console.error(`DELETE ERROR:`, error);
        throw error;
      }
    },
    uploadSurveyResults: async (obj, args, context, inflow) => {
      const results = args.results || {}
      requireParticipantOrStaff(context, results.pid)
      const filter = { surveyId: args.surveyId }
      const update = { $set: { results: args.results } }
      const options = { upsert: true }

      return await context.db.collection('surveyResults').updateOne(filter, update, options)
    },
    uploadDemographics: async (obj, args, context, inflow) => {
      requireParticipantOrStaff(context, args.surveyId)
      const filter = { surveyId: args.surveyId }
      const update = { $set: { results: args.results } }
      const options = { upsert: true }

      return await context.db.collection('demographicsData').updateOne(filter, update, options)
    },
    uploadScenarioResults: async (obj, args, context, inflow) => {
      const results = args.results
      for (const result of results) {
        requireParticipantOrStaff(context, result.participantID)
        if (result.participantID.toLowerCase().includes('test')) { continue }
        await context.db.collection('userScenarioResults').insertOne(result)
      }
    },
    upsertScenarioResult: async (obj, args, context, inflow) => {
      const result = args.result;
      if (!result || !result.participantID) return null;
      requireParticipantOrStaff(context, result.participantID)
      if (result.participantID.toLowerCase().includes('test')) { return null; }
      return await context.db.collection('userScenarioResults').updateOne(
        { participantID: result.participantID, scenario_id: result.scenario_id, evalNumber: result.evalNumber },
        { $set: result },
        { upsert: true }
      );
    },
    updatePidBounds: async (obj, args, context, info) => {
      await requireAdmin(context, args.caller)
      const res = await context.db.collection('surveyVersion').findOneAndUpdate(
        {},
        {
          $set: {
            lowPid: args.lowPid,
            highPid: args.highPid,
          }
        },
        { upsert: true, returnDocument: 'after' }
      )

      return res.value
    },
    updateShowDemographics: async (obj, args, context, info) => {
      await requireAdmin(context, args.caller)
      const res = await context.db.collection('surveyVersion').findOneAndUpdate(
        {},
        {
          $set: {
            showDemographics: args.showDemographics
          }
        },
        { upsert: true, returnDocument: 'after' }
      )
      return res.value
    },
    addNewParticipantToLog: async (obj, args, context, inflow) => {
      // Open to anyone (a participant has no account yet), so the payload is validated and
      // rebuilt server-side and each address gets a small budget of new participants.
      try {
        limitParticipantEnrollment(context.req)
      } catch (error) {
        context.isRateLimit = true
        context.retryAfter = error.retryAfter
        throw new GraphQLError(error.message, { extensions: { code: '429' } })
      }
      args.participantData = await buildParticipantLogEntry(context.db, args.participantData)
      try {
        const timestamp = generateServerTimestamp();
        
        const generatedPid = await getNextParticipantId(context.db)
        args.participantData.ParticipantID = generatedPid;

        // try to insert with our validated PID
        try {
          args.participantData.timestamp = timestamp;
          const result = await context.db.collection('participantLog').insertOne(args.participantData);
          console.log(`[${timestamp}] Insert SUCCESS for PID: ${args.participantData.ParticipantID}`);
          const participantToken = signParticipantToken(generatedPid)
          return { ...result, generatedPid, participantToken };
        } catch (error) {
          if (error.code === 11000) { // ff we hit a duplicate
            console.log(`[${timestamp}] DUPLICATE KEY ERROR for PID: ${args.participantData.ParticipantID}`);
            console.log(`[${timestamp}] Retrying with new PID generation`);

            // get absolute latest highest PID 
            const retryPid = await getNextParticipantId(context.db);
            console.log(`[${timestamp}] New retry PID generated: ${retryPid}`);

            args.participantData.ParticipantID = retryPid;

            console.log(`[${timestamp}] Attempting final insert with PID: ${retryPid}`);
            const retryResult = await context.db.collection('participantLog')
              .insertOne(args.participantData);
            console.log(`[${timestamp}] Retry insert SUCCESS for PID: ${retryPid}`);
            const participantToken = signParticipantToken(retryPid)
            return { ...retryResult, participantToken };
          }
          console.error(`[${timestamp}] NON-DUPLICATE ERROR:`, error);
          throw error;
        }
      } catch (error) {
        const timestamp = generateServerTimestamp()
        console.error(`[${timestamp}] CRITICAL ERROR in addNewParticipantToLog:`, error);
        if (error.code === 11000) {
          return -1;
        }
        else {
          throw error;
        }

      }
    },
    updateSurveyVersion: async (obj, args, context, inflow) => {
      await requireAdmin(context, args.caller)
      const result = await context.db.collection('surveyVersion').findOneAndUpdate(
        {},
        { $set: { version: args['version'] } },
        { upsert: true }
      );
      return result.value.version;
    },
    updateUIStyle: async (obj, args, context, inflow) => {
      await requireAdmin(context, args.caller)
      const result = await context.db.collection('uiStyle').findOneAndUpdate(
        {},
        { $set: { version: args['version'] } },
        { upsert: true }
      )
      return result.value.version
    },
    updateParticipantLog: async (obj, args, context, inflow) => {
      requireParticipantOrStaff(context, args.pid)
      return await context.db.collection('participantLog').update(
        { "ParticipantID": Number(args["pid"]) },
        { $set: sanitizeParticipantLogUpdates(args["updates"]) }
      );
    },
    getServerTimestamp: async () => {
      return generateServerTimestamp();
    },
    updateTextEval: async (obj, args, context, info) => {
      await requireAdmin(context, args.caller)
      const result = await context.db.collection('surveyVersion').findOneAndUpdate(
        {},
        { $set: { textScenarios: args.eval } },
        { upsert: true, returnDocument: 'after' }
      );
      return result.value.textScenarios;
    },
    deleteDataByPID: async (obj, args, context, inflow) => {
      await requireAdmin(context, args.caller)
      const foundPlog = await context.db.collection('participantLog').find({ 'ParticipantID': Number(args['pid']) }).toArray();
      const foundText = await context.db.collection('userScenarioResults').find({ 'participantID': args['pid'] }).toArray();
      const foundSurvey = await context.db.collection('surveyResults').find({ 'results.Participant ID Page.questions.Participant ID.response': args['pid'] }).toArray();
      const oldEnough = (milliseconds) => {
        if (isNaN(milliseconds)) {
          return true;
        }
        return (milliseconds / (1000 * 60 * 60)) >= 24;
      };
      const now = new Date();
      let allOldEnough = true;

      // check that pid was created at least 24 hours ago
      for (const doc of foundPlog) {
        if (!doc['timeCreated']) {
          continue;
        }
        const plogDate = new Date(doc['timeCreated']);
        const timeSincePID = now - plogDate;
        if (!oldEnough(timeSincePID)) {
          allOldEnough = false;
          break;
        }
      }

      // check that text ended 24 hours ago OR if incomplete, was started 24 hours ago
      for (const doc of foundText) {
        let timeToCheck = doc.timeComplete;
        if (!timeToCheck) {
          timeToCheck = doc.startTime;
        }
        const timeSinceText = now - Date(timeToCheck);
        if (!oldEnough(timeSinceText)) {
          allOldEnough = false;
          break;
        }
      }

      // check that survey ended 24 hours ago OR if incomplete, was started 24 hours ago
      for (const doc of foundSurvey) {
        if (!doc.results) {
          continue;
        }
        let timeToCheck = doc.results.timeComplete;
        if (!timeToCheck) {
          timeToCheck = doc.results.startTime;
        }
        const timeSinceText = now - Date(timeToCheck);
        if (!oldEnough(timeSinceText)) {
          allOldEnough = false;
          break;
        }
      }


      if (!allOldEnough) {
        throw new GraphQLError('Data is not yet 24 hours old. Please wait to delete.', {
          extensions: { code: '400' }
        });
      }

      const plogRes = await context.db.collection('participantLog').deleteMany({ 'ParticipantID': Number(args['pid']) });
      const textRes = await context.db.collection('userScenarioResults').deleteMany({ 'participantID': args['pid'] });
      const surveyRes = await context.db.collection('surveyResults').deleteMany({ 'results.Participant ID Page.questions.Participant ID.response': args['pid'] });
      const rawSimRes = await context.db.collection('humanSimulatorRaw').deleteMany({ 'pid': args['pid'] });
      const analyzedSimRes = await context.db.collection('humanSimulator').deleteMany({ 'pid': args['pid'] });
      return { plogRes, textRes, surveyRes, rawSimRes, analyzedSimRes };
    },
    updateScenarioResult: async (obj, args, context, inflow) => {
      await requireAdmin(context, args.caller)
      const result = await context.db.collection('userScenarioResults').updateOne(
        { _id: new ObjectId(args.id) },
        { $set: args.updates }
      );
      return { ok: result.modifiedCount > 0, modifiedCount: result.modifiedCount };
    },
  },
  StringOrFloat: new GraphQLScalarType({
    name: "StringOrFloat",
    description: "A String or a Float union type",
    serialize(value) {
      if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
        throw new Error("Value must be either a String, Boolean, or an Int");
      }

      return value;
    },
    parseValue(value) {
      if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
        throw new Error("Value must be either a String, Boolean, or an Int");
      }

      return value;
    },
    parseLiteral(ast) {
      switch (ast.kind) {
        case Kind.FLOAT: return parseFloat(ast.value);
        case Kind.STRING: return ast.value;
        case Kind.BOOLEAN: return ast.value;
        default:
          throw new Error("Value must be either a String, Boolean, or a Float");
      }
    }
  })
};

module.exports = {
  typeDefs,
  resolvers
};
