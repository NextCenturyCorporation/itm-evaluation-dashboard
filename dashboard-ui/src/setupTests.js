import '@testing-library/jest-dom';
import '@testing-library/jest-dom/extend-expect';
import unfetch from 'unfetch';
const mongoose = require('mongoose');
import { ApolloServer } from 'apollo-server';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { mergeTypeDefs, mergeResolvers } from '@graphql-tools/merge';
import { typeDefs, resolvers } from '../../node-graphql/server.schema.js';
import { AdmLog, ParticipantLog, SessionConfig, SurveyConfig, SurveyResults, SurveyVersion, TextBasedConfig, UiStyle, UserScenarioResults, EvalData} from './__mocks__/mockDbSchema.js';
import { admMocks, surveyResultMock, surveyV5, surveyV7, textConfigMocks, userScenarioResultMock, evalDataMock } from './__mocks__/mockData.js';

global.fetch = unfetch;
global.URL.createObjectURL = jest.fn(() => 'mock-object-url');

// Browser-driven tests can run more slowly in Linux CI than on a developer workstation.
// Keep the local default reasonable while allowing CI to override it through Compose.
const configuredTestTimeout = Number(process.env.JEST_TEST_TIMEOUT);
jest.setTimeout(
    Number.isFinite(configuredTestTimeout) && configuredTestTimeout > 0
        ? configuredTestTimeout
        : 30000
);

const configuredCleanupTimeout = Number(process.env.JEST_CLEANUP_TIMEOUT);
const cleanupTimeout = Number.isFinite(configuredCleanupTimeout) && configuredCleanupTimeout > 0
    ? configuredCleanupTimeout
    : 30000;

async function cleanupStep(label, action) {
    const suite = expect.getState().testPath.split(/[\\/]/).pop();
    const started = Date.now();
    console.log(`[test cleanup] ${suite}: ${label} started`);
    let timer;
    try {
        await Promise.race([
            Promise.resolve().then(action),
            new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error(`${label} exceeded ${cleanupTimeout} ms`)), cleanupTimeout);
            })
        ]);
        console.log(`[test cleanup] ${suite}: ${label} finished (${Date.now() - started} ms)`);
    } finally {
        clearTimeout(timer);
    }
}

let mongoServer;
let graphqlServer;
let mongoUri;

beforeAll(async () => {
    try {
        const externalMongoUri = process.env.TEST_MONGO_URL;

        if (externalMongoUri) {
            const uniqueDatabaseName =
                `dashboard-test-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

            mongoUri = `${externalMongoUri.replace(/\/$/, '')}/${uniqueDatabaseName}`;
            console.log(`Using external test MongoDB: ${mongoUri}`);
        } else {
            mongoServer = await MongoMemoryServer.create();
            mongoUri = mongoServer.getUri();
            console.log(`Using MongoMemoryServer: ${mongoUri}`);
        }

        await mongoose.connect(mongoUri, {
            useNewUrlParser: true,
            useUnifiedTopology: true
        });

        const surveyResults = new SurveyResults(surveyResultMock);

        await surveyResults.save();

        for (const textConfigMock of textConfigMocks) {
            const textConfig = new TextBasedConfig(textConfigMock);

            await textConfig.save();
        }

        for (const admMock of admMocks) {
            const adm = new AdmLog(admMock);
            await adm.save();
        }

        const uiStyle = new UiStyle({
            version: 'updated',
        });

        await uiStyle.save();
        const surveyNum = process.env.REACT_APP_TEST_SURVEY_VERSION;

        const surveyToTextMap = {
            5: 'phase1',
            6: 'Phase 2 June 2025 Collaboration',
            7: 'Phase 2 July 2025 Collaboration'
        };

        // Insert the mock surveyVersion data
        const surveyVersion = new SurveyVersion({
            version: surveyNum,
            lowPid: surveyNum == 5 ? 202501700 : 202507100,
            highPid: surveyNum == 5 ? 202501900 : 202507300,
            textScenarios: surveyToTextMap[surveyNum]
        });

        await surveyVersion.save();

        const surveyConfig4 = new SurveyConfig({
            _id: 'delegation_v4.0',
            survey: {
                pages: [{
                    name: "Participant ID Page",
                    elements: [
                        {
                            type: "text",
                            name: "Participant ID",
                            title: "Enter Participant ID:",
                            isRequired: true
                        }]
                }]
            }
        });
        const surveyConfig5 = new SurveyConfig(surveyV5);
        const surveyConfig7 = new SurveyConfig(surveyV7);
        await surveyConfig4.save();
        await surveyConfig5.save();
        await surveyConfig7.save();
        const { ObjectId } = require('mongodb');

        const sessionConfig = new SessionConfig({
            _id: new ObjectId("67991d239acd0b5980ffbf69"),
            userId: "67991d239acd0b1b94ffbf64",
            token: "test-session-token",
            valid: true
        });
        await sessionConfig.save();

        const participantLog = new ParticipantLog({
            "Type": "Mil",
            "ParticipantID": 202409101,
            "Text-1": "AD-1",
            "Text-2": "ST-1",
            "Sim-1": "AD-2",
            "Sim-2": "ST-2",
            "Del-1": "AD-3",
            "Del-2": "ST-3",
            "ADMOrder": 1,
            "claimed": true,
            "simEntryCount": 4,
            "surveyEntryCount": 1,
            "textEntryCount": 5,
            "hashedEmail": "595c55a027391bd9e55844e769594dd102002f9e846704568261ddbeabc19662"
        });

        await participantLog.save()

        const evalData = new EvalData(evalDataMock);

        await evalData.save();

        const userScenarioResults = new UserScenarioResults(userScenarioResultMock);

        await userScenarioResults.save();

        jest.mock('@accounts/graphql-api', () => {
            const { testUsers, usernamesToIgnoreWarnings } = require('./__mocks__/mockUsers.js');
            const jwt = require('../../node-graphql/node_modules/jsonwebtoken');
            const { TOKEN_SECRET } = require('../../node-graphql/account-configs');
            if (!TOKEN_SECRET) {
                throw new Error('Test authentication requires TOKEN_SECRET in node-graphql/account-configs.js.');
            }
            let lastAuthenticatedUser = null;
            return {
                getLastAuthenticatedUser: () => lastAuthenticatedUser,
                AccountsModule: {
                    forRoot: jest.fn(() => ({
                        typeDefs: `
                            type Email {
                                address: String
                                verified: Boolean
                            }

                            type Token {
                                refreshToken: String
                                accessToken: String
                            }

                            type LoginResult {
                                sessionId: String
                                tokens: Token
                                user: User
                            }

                            type User {
                                id: ID!
                                username: String
                                emails: [Email]
                                userId: String
                                loginResult: LoginResult
                                deactivated: Boolean
                            }

                            input CreateUserInput {
                                username: String!
                                email: String!
                                password: String!
                            }

                            input UserInput {
                                email: String
                                username: String
                            }

                            input LoginUserPasswordService {
                                user: UserInput
                                password: String
                            }

                            input AuthenticateParamsInput {
                                user: UserInput
                                password: String!
                            }


                            type AuthPayload {
                                tokens: Token
                                user: User
                                sessionId: String
                            }

                            type Mutation {
                                createUser(user: CreateUserInput!): User
                                authenticate(params: AuthenticateParamsInput!, serviceName: String): AuthPayload
                                refreshTokens(accessToken: String, refreshToken: String): AuthPayload
                                logout: Boolean
                            }

                            type Query {
                                getUser: User
                            }
                        `,
                        resolvers: {
                            Mutation: {
                                authenticate: jest.fn((parent, { params, serviceName }) => {
                                    const foundUser = testUsers.find((user) => params.user?.username?.toLowerCase() == user.username.toLowerCase() || params.user?.email?.toLowerCase() == user.email.toLowerCase());
                                    if (foundUser?.password != params.password) {
                                        return null;
                                    }
                                    lastAuthenticatedUser = foundUser;
                                    return {
                                        "sessionId": "67991d239acd0b5980ffbf69",
                                        "tokens": {
                                            "refreshToken": jwt.sign({}, TOKEN_SECRET, { expiresIn: '7d' }),
                                            "accessToken": jwt.sign({ data: { token: "test-session-token" } }, TOKEN_SECRET, { expiresIn: '1h' }),
                                        },
                                        "user": {
                                            "id": "67991d239acd0b1b94ffbf64",
                                            "emails": [
                                                {
                                                    "address": params.user.email,
                                                    "verified": false,
                                                }
                                            ],
                                            "username": foundUser.username,
                                            "admin": foundUser.admin,
                                            "evaluator": foundUser.evaluator,
                                            "experimenter": foundUser.experimenter,
                                            "adeptUser": foundUser.adeptUser,
                                            "approved": foundUser.approved,
                                            "rejected": foundUser.rejected,
                                        },
                                    }
                                }),
                                createUser: jest.fn(async (parent, { user }) => {
                                    const foundUser = testUsers.find((testUser) => testUser.username.toLowerCase() == user.username.toLowerCase());
                                    if (!foundUser) {
                                        if (usernamesToIgnoreWarnings.find((uname) => uname.toLowerCase() == user.username.toLowerCase()) == null) {
                                            // do not warn if we are expecting this to fail. 
                                            console.warn(`Error creating user with username ${user.username}. Please check the mockUsers.js file and ensure you have entered the information correctly.`);
                                        }
                                        return null;
                                    }
                                    const { User } = require('./__mocks__/mockDbSchema.js');
                                    const userData = {
                                        username: user.username,
                                        emails: [{ address: user.email, verified: false }],
                                        admin: foundUser.admin,
                                        evaluator: foundUser.evaluator,
                                        experimenter: foundUser.experimenter,
                                        adeptUser: foundUser.adeptUser,
                                        approved: foundUser.approved,
                                        rejected: foundUser.rejected
                                    };
                                    const { ObjectId } = require('mongodb');
                                    if (user.username == 'admin')
                                        userData['_id'] = new ObjectId("67991d239acd0b1b94ffbf64");

                                    const newUser = new User(userData);

                                    await newUser.save();

                                    return {
                                        userId: null,
                                        loginResult: null
                                    };
                                }),
                                refreshTokens: jest.fn((parent, { accessToken, refreshToken }) => {
                                    return {
                                        "sessionId": "67991d239acd0b5980ffbf69",
                                        "tokens": {
                                            "refreshToken": refreshToken,
                                            "accessToken": accessToken,
                                        },
                                    };
                                }),
                                logout: jest.fn(() => {
                                    lastAuthenticatedUser = null;
                                    return true;
                                })
                            },
                            Query: {
                                getUser: jest.fn(() => {
                                    if (lastAuthenticatedUser == null)
                                        return null;
                                    return {
                                        id: 'mock-user-id',
                                        username: lastAuthenticatedUser.username,
                                        emails: [{ address: lastAuthenticatedUser.email }],
                                        admin: lastAuthenticatedUser.admin,
                                        evaluator: lastAuthenticatedUser.evaluator,
                                        adeptUser: lastAuthenticatedUser.adeptUser,
                                        experimenter: lastAuthenticatedUser.experimenter,
                                        approved: lastAuthenticatedUser.approved,
                                        rejected: lastAuthenticatedUser.rejected
                                    };
                                }),
                            },
                        },
                        context: jest.fn(() => {
                            return {

                                user: { id: 'mock-user-id', username: 'mock-username', email: 'mock-email' },
                                sessionId: 'mock-session-id',
                            }
                        })
                    })),
                }
            };
        });

        // Mock AccountsModule and merge typeDefs and resolvers
        const { AccountsModule } = require('@accounts/graphql-api');
        const accountsGraphQL = AccountsModule.forRoot();

        const mergedTypeDefs = mergeTypeDefs([typeDefs, accountsGraphQL.typeDefs]);
        const mergedResolvers = mergeResolvers([resolvers, accountsGraphQL.resolvers]);

        graphqlServer = new ApolloServer({
            typeDefs: mergedTypeDefs,
            resolvers: mergedResolvers,
            context: ({ req }) => {
                const { getLastAuthenticatedUser } = require('@accounts/graphql-api')
                const { verifyParticipantToken } = require('../../node-graphql/participantAuth.js')

                let currentUser = null
                const auth = req.headers.authorization || '';
                if (auth.startsWith('Bearer ')) {
                    currentUser = getLastAuthenticatedUser()
                }

                const participant = verifyParticipantToken(req.headers['x-participant-token'])
                return { db: mongoose.connection.db, req: req, currentUser, participant };
            }
        });

        // Start the server on port 4000
        await graphqlServer.listen({ port: process.env.REACT_APP_GRAPHQL_TEST_PORT });
    } catch (error) {
        console.error("Error in beforeAll:", error);
        throw error;
    }
});

afterEach(() => {
    jest.clearAllMocks(); // Resets mock function calls and state
});

afterAll(async () => {
    const errors = [];
    const cleanup = async (label, action) => {
        try {
            await cleanupStep(label, action);
        } catch (error) {
            console.error(`[test cleanup] ${label} failed: ${error.message}`);
            errors.push(error);
        }
    };

    if (global.context) {
        const testContext = global.context;
        // Closing the context closes all its pages without Page.close's
        // separate, unbounded wait for Chromium's target-closed event.
        // Clear the managed references so the environment won't close them twice.
        global.page = undefined;
        global.context = undefined;
        await cleanup('browser context close', () => testContext.close());
    }
    if (graphqlServer) {
        await cleanup('GraphQL server stop', () => graphqlServer.stop());
    }
    if (mongoose.connection.readyState !== 0) {
        if (process.env.TEST_MONGO_URL && mongoose.connection.db) {
            await cleanup('test database drop', () => mongoose.connection.db.dropDatabase());
        }
        await cleanup('MongoDB disconnect', () => mongoose.disconnect());
    }
    if (mongoServer) {
        await cleanup('MongoMemoryServer stop', () => mongoServer.stop());
    }
    if (errors.length) {
        throw new Error(`Test cleanup failed: ${errors.map(error => error.message).join('; ')}`);
    }
}, cleanupTimeout * 5 + 5000);
