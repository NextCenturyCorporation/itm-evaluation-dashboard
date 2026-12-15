const RATE_LIMIT_WINDOW = 60 * 1000;
// 300 seems sufficiently high that no honest user would ever come close
const RATE_LIMIT = 300;
// clear memory after 5 mins
const RATE_LIMIT_CLEANUP_INTERVAL = 5 * 60 * 1000;

const rateLimitStore = {
    // ipAddress to count, timestamps, lastRequest
    users: new Map(),

    recordRequest(ip) {
        const now = Date.now();
        const windowStart = now - RATE_LIMIT_WINDOW;

        if (!this.users.has(ip)) {
            this.users.set(ip, {
                count: 1,
                timestamps: [now],
                lastRequest: now
            });
            return {
                count: 1,
                limit: RATE_LIMIT,
                remaining: RATE_LIMIT - 1,
                reset: Math.ceil(RATE_LIMIT_WINDOW / 1000)
            };
        }

        const user = this.users.get(ip);
        // sliding window (remove hits from outside window)
        user.timestamps = user.timestamps.filter(ts => ts > windowStart);

        user.timestamps.push(now);
        user.count = user.timestamps.length;
        user.lastRequest = now;

        if (user.timestamps.length > Math.max(RATE_LIMIT, 100)) {
            user.timestamps = user.timestamps.slice(-Math.max(RATE_LIMIT, 100));
        }

        const oldestTimestamp = Math.min(...user.timestamps);
        const resetMs = Math.max(0, oldestTimestamp + RATE_LIMIT_WINDOW - now);
        const resetSeconds = Math.ceil(resetMs / 1000);

        // Update user in store
        this.users.set(ip, user);

        return {
            count: user.count,
            limit: RATE_LIMIT,
            remaining: Math.max(0, RATE_LIMIT - user.count),
            reset: resetSeconds
        };
    },

    // remove users who havent made recent requests from memory 
    cleanup() {
        const now = Date.now();
        const cutoff = now - (RATE_LIMIT_WINDOW * 2);

        for (const [key, user] of this.users.entries()) {
            if (user.lastRequest < cutoff) {
                this.users.delete(key);
            }
        }
    },
};

// save memory
setInterval(() => {
    rateLimitStore.cleanup();
}, RATE_LIMIT_CLEANUP_INTERVAL).unref();

// The client's address as nginx saw it. nginx overwrites X-Real-IP with $remote_addr, so it
// cannot be forged. X-Forwarded-For is appended to, not replaced: only its last entry was
// added by nginx; everything before it is whatever the client sent. Keying on the whole
// header let a client get a fresh rate limit bucket per request by changing it.
function clientIp(req) {
    const realIp = req.headers['x-real-ip'];
    if (realIp) return String(realIp).trim();
    const forwarded = req.headers['x-forwarded-for'];
    if (forwarded) return String(forwarded).split(',').pop().trim();
    return req.socket?.remoteAddress || req.connection?.remoteAddress || req.ip || '0.0.0.0';
}

// Separate, stricter budget for creating participantLog entries, which needs no login.
// A real participant enrolls once; the default leaves room for a lab of participants behind one NAT.
const ENROLL_WINDOW = 10 * 60 * 1000;
const ENROLL_LIMIT = Number(process.env.PARTICIPANT_ENROLL_LIMIT) || 30;
const enrollments = new Map();

setInterval(() => {
    const cutoff = Date.now() - ENROLL_WINDOW;
    for (const [ip, times] of enrollments.entries()) {
        if (times[times.length - 1] < cutoff) enrollments.delete(ip);
    }
}, RATE_LIMIT_CLEANUP_INTERVAL).unref();

function limitParticipantEnrollment(req) {
    if (!req) return;
    const ip = clientIp(req);
    const now = Date.now();
    const times = (enrollments.get(ip) || []).filter(ts => ts > now - ENROLL_WINDOW);
    if (times.length >= ENROLL_LIMIT) {
        console.warn(`Participant enrollment limit exceeded for IP ${ip}`);
        const error = new Error('Too many new participants from this address. Please try again later.');
        error.isRateLimit = true;
        error.retryAfter = Math.ceil((times[0] + ENROLL_WINDOW - now) / 1000);
        throw error;
    }
    times.push(now);
    enrollments.set(ip, times);
}

function rateLimit(req) {
    try {
        const ip = clientIp(req);


        const rateLimitInfo = rateLimitStore.recordRequest(ip);


        if (rateLimitInfo.count > rateLimitInfo.limit) {
            // user is doing that too much! 
            console.warn(`Rate limit exceeded for IP ${ip}: ${rateLimitInfo.count}/${rateLimitInfo.limit} requests`);

            // gql error would not save custom error status or code for some reasons
            const error = new Error('Rate limit exceeded. Please try again later.');
            error.isRateLimit = true
            error.retryAfter = rateLimitInfo.reset;

            throw error;
        }

        return {
            success: true,
            ip,
            ...rateLimitInfo
        };
    } catch (error) {
        throw error;
    }
}

module.exports = {
    rateLimit,
    clientIp,
    limitParticipantEnrollment
};