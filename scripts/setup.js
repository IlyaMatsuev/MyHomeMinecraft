#!/usr/bin/env node
// Creates .env file (if doesn't exist), and updates the server/minecraft settings when empty

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline/promises');

const MC_USERNAME_REGEX = /^\w{3,16}$/;
const HOSTNAME_REGEX = /^[\w.-]+$/;
const VERSION_REGEX = /^\d[\w.-]*$/;
const QUOTED_VALUE_REGEX = /^(["'])(.*)\1$/;
const YES_NO_REGEX = /^(y(es)?|no?)$/i;
// Loopback, Docker/VM bridges and VPNs: not reachable by players on the LAN
const VIRTUAL_INTERFACE_REGEX = /^(lo|docker|br-|veth|virbr|tailscale|wg)/;
const ENV_LINE_REGEX = key => new RegExp(`^${key}=(.*)$`, 'm');

const hasTerminal = Boolean(process.stdin.isTTY && process.stdout.isTTY);

const projectRootPath = path.join(__dirname, '..');
const projectEnvPath = path.join(projectRootPath, '.env');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

main().catch(error => {
    // Ctrl+C rejects the pending rl.question()
    if (error.code !== 'ABORT_ERR') {
        throw error;
    }
    process.exit(130);
});

async function main() {
    if (!fs.existsSync(projectEnvPath)) {
        fs.copyFileSync(path.join(projectRootPath, '.env.example'), projectEnvPath);
        console.log('Created .env from .env.example');
    }
    let env = fs.readFileSync(projectEnvPath, 'utf8');

    if (!get(env, 'SERVER_ADDRESS')) {
        const serverIp = getServerIp();
        const question = `Address players connect to, without port (hostname/IP)${serverIp ? ` [${serverIp}]` : ''}: `;

        // Empty answer is only allowed when there's a detected IP to fall back to
        const address = await askMatching(question, HOSTNAME_REGEX, 'Hostname or IP only, no port.', Boolean(serverIp));
        env = set(env, 'SERVER_ADDRESS', address || serverIp);
    }

    if (!get(env, 'VERSION')) {
        env = set(env, 'VERSION', await askMatching('Minecraft version (e.g. 26.3): ', VERSION_REGEX, 'A specific release, not LATEST.'));
    }

    if (!get(env, 'ONLINE_MODE')) {
        const offline = await askYesNo('Allow unofficial launchers like TLauncher (offline mode)? [Y/n] ', true);
        env = set(env, 'ONLINE_MODE', offline ? 'false' : 'true');
    }

    if (!get(env, 'OPS')) {
        env = set(env, 'OPS', await askUsername('Admin username: '));
    }
    env = addOfflineSuffix(env, 'OPS');

    if (!get(env, 'ENABLE_WHITELIST')) {
        const enable = await askYesNo('Enable whitelist? [y/N] ');
        env = set(env, 'ENABLE_WHITELIST', enable ? 'true' : 'false');
    }

    if (get(env, 'ENABLE_WHITELIST').toLowerCase() === 'true' && !get(env, 'WHITELIST')) {
        // Admins are always whitelisted
        const admins = getNames(env, 'OPS');
        const names = hasTerminal ? await askWhitelist(admins) : admins;
        env = set(env, 'WHITELIST', names.join(','));
    }
    env = addOfflineSuffix(env, 'WHITELIST');

    rl.close();
    fs.writeFileSync(projectEnvPath, env);
}

function get(env, key) {
    const match = env.match(ENV_LINE_REGEX(key));
    return match ? match[1].trim().replace(QUOTED_VALUE_REGEX, '$2') : '';
}

function set(env, key, value) {
    const line = ENV_LINE_REGEX(key);
    return line.test(env) ? env.replace(line, `${key}=${value}`) : `${env.trimEnd()}\n${key}=${value}\n`;
}

function getNames(env, key) {
    return get(env, key)
        .split(',')
        .map(name => name.trim())
        .filter(Boolean);
}

// Offline players get a name-based UUID: `:offline` makes the image generate it instead of looking up the official account
function addOfflineSuffix(env, key) {
    if (get(env, 'ONLINE_MODE').toLowerCase() !== 'false' || !get(env, key)) {
        return env;
    }
    // The image also accepts UUIDs, which don't need the suffix
    const names = getNames(env, key).map(name => (MC_USERNAME_REGEX.test(name) ? `${name}:offline` : name));
    return set(env, key, [...new Set(names)].join(','));
}

async function askWhitelist(admins) {
    console.log(`Whitelisted usernames, one per line, empty line to finish (already added: ${admins.join(', ')})`);
    const names = new Set(admins);
    while (true) {
        const name = await askUsername('> ', true);
        if (!name) {
            return [...names];
        }
        names.add(name);
    }
}

// Empty answer picks the default
async function askYesNo(question, defaultAnswer = false) {
    const answer = await askMatching(question, YES_NO_REGEX, '', true);
    return answer ? answer.toLowerCase().startsWith('y') : defaultAnswer;
}

function askUsername(question, allowEmpty = false) {
    return askMatching(question, MC_USERNAME_REGEX, 'Usernames are 3-16 characters: letters, digits, underscore.', allowEmpty);
}

async function askMatching(question, regex, hint, allowEmpty = false) {
    while (true) {
        const answer = await ask(question);
        if ((allowEmpty && !answer) || regex.test(answer)) {
            return answer;
        }
        console.log(hint);
    }
}

function ask(question) {
    if (!hasTerminal) {
        console.error(`No terminal to answer "${question.trim()}": fill the empty values in .env manually.`);
        process.exit(1);
    }
    return rl.question(question).then(answer => answer.trim());
}

function getServerIp() {
    const addresses = Object.entries(os.networkInterfaces())
        .filter(([name]) => !VIRTUAL_INTERFACE_REGEX.test(name))
        .flatMap(([, list]) => list);
    return addresses.find(address => address.family === 'IPv4' && !address.internal)?.address ?? '';
}
