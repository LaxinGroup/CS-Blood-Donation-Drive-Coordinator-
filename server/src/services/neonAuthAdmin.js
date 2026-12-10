// Deletes a Neon Auth (Managed Better Auth) user through the Neon API (beta endpoint):
// DELETE https://console.neon.tech/api/v2/projects/{project_id}/branches/{branch_id}/auth/users/{auth_user_id}
// Docs: https://neon.com/docs/reference/api/auth/delete-branch-neon-auth-user
// The API key is a server-only secret: it is never logged or sent to the browser.
require('dotenv').config({ quiet: true });

const NEON_API_BASE = 'https://console.neon.tech/api/v2';
const REQUEST_TIMEOUT_MS = 10000;

function httpError(statusCode, message) {
    const err = new Error(message);
    err.statusCode = statusCode;
    return err;
}

function readConfig() {
    const apiKey = process.env.NEON_API_KEY;
    const projectId = process.env.NEON_PROJECT_ID;
    const branchId = process.env.NEON_AUTH_BRANCH_ID;
    if (!apiKey || !projectId || !branchId) return null;
    return { apiKey, projectId, branchId };
}

function isNeonAuthAdminConfigured() {
    return readConfig() !== null;
}

function deleteUrl({ projectId, branchId }, authUserId) {
    const parts = [projectId, branchId, authUserId].map(encodeURIComponent);
    return `${NEON_API_BASE}/projects/${parts[0]}/branches/${parts[1]}/auth/users/${parts[2]}`;
}

// Resolves when the user is gone (2xx, or 404 = already deleted). Throws a 502/503 otherwise.
async function deleteNeonAuthUser(authUserId) {
    const config = readConfig();
    if (!config) {
        throw httpError(503, "User deletion isn't configured. Nothing was deleted.");
    }

    let response;
    try {
        response = await fetch(deleteUrl(config, authUserId), {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${config.apiKey}`, Accept: 'application/json' },
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
    } catch (err) {
        console.warn(`[neon-auth-admin] Delete request failed: ${err.name}`);
        throw httpError(502, 'Could not reach Neon to delete the sign-in account. Nothing was deleted.');
    }

    if (response.ok || response.status === 404) return;

    console.warn(`[neon-auth-admin] Delete rejected with status ${response.status}`);
    throw httpError(502, 'Could not delete the sign-in account. Nothing was deleted.');
}

module.exports = { deleteNeonAuthUser, isNeonAuthAdminConfigured };
