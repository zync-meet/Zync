const jwt = require('jsonwebtoken');
const axios = require('axios');

if (!process.env.GITHUB_APP_ID) {
    console.log('[github] GITHUB_APP_ID not set — GitHub App features disabled');
}

const getAppJwt = () => {
    const appId = process.env.GITHUB_APP_ID;
    const rawKey = process.env.GITHUB_PRIVATE_KEY || process.env.GITHUB_APP_PRIVATE_KEY || '';
    if (!appId || !rawKey) {
        return null;
    }
    const privateKey = rawKey.replace(/\\n/g, '\n');

    const now = Math.floor(Date.now() / 1000);
    const payload = {
        iat: now - 60,
        exp: now + (5 * 60),
        iss: appId
    };

    return jwt.sign(payload, privateKey, { algorithm: 'RS256' });
};

const getInstallationAccessToken = async (installationId) => {
    const jwtToken = getAppJwt();
    if (!jwtToken) {
        return null;
    }

    try {
        const response = await axios.post(
            `https://api.github.com/app/installations/${installationId}/access_tokens`,
            {},
            {
                headers: {
                    'Authorization': `Bearer ${jwtToken}`,
                    'Accept': 'application/vnd.github.v3+json'
                }
            }
        );
        return response.data.token;
    } catch (error) {
        console.error('Error fetching installation token:', error);
        throw error;
    }
};

module.exports = { getInstallationAccessToken, getAppJwt };
