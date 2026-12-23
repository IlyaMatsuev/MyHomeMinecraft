const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const UUID = '069a79f4-44e9-4726-a5be-fca90e38aaf5';
const REQUIRED = { SERVER_ADDRESS: 'mc.example.com', OPS: 'Homer', ENABLE_WHITELIST: 'false' };

test('adds the missing :offline suffix to the names in OPS and WHITELIST', t => {
    const { env } = setup(t, { ...REQUIRED, OPS: 'Homer,Marge:offline', WHITELIST: `Bart,${UUID}` });

    assert.match(env, /^OPS=Homer:offline,Marge:offline$/m);
    assert.match(env, new RegExp(`^WHITELIST=Bart:offline,${UUID}$`, 'm'));
});

test('reads the names saved with quotes and spaces', t => {
    const { env } = setup(t, { ...REQUIRED, OPS: "'Homer, Marge'", WHITELIST: '"Bart, Lisa"' });

    assert.match(env, /^OPS=Homer:offline,Marge:offline$/m);
    assert.match(env, /^WHITELIST=Bart:offline,Lisa:offline$/m);
});

test('leaves the names without a suffix in online mode', t => {
    const { env } = setup(t, { ...REQUIRED, ONLINE_MODE: 'true', WHITELIST: 'Bart' });

    assert.match(env, /^OPS=Homer$/m);
    assert.match(env, /^WHITELIST=Bart$/m);
});

test('whitelists OPS when WHITELIST is empty and there is no terminal', t => {
    const { env } = setup(t, { ...REQUIRED, ENABLE_WHITELIST: 'true' });

    assert.match(env, /^WHITELIST=Homer:offline$/m);
});

test('accepts uppercase values', t => {
    const { env } = setup(t, { ...REQUIRED, ONLINE_MODE: 'FALSE', ENABLE_WHITELIST: 'TRUE' });

    assert.match(env, /^WHITELIST=Homer:offline$/m);
});

test('leaves WHITELIST empty when the whitelist is disabled', t => {
    const { env } = setup(t, REQUIRED);

    assert.match(env, /^WHITELIST=$/m);
});

test('changes nothing on the second run', t => {
    const { status, env, run } = setup(t, { ...REQUIRED, OPS: 'Homer,Marge', ENABLE_WHITELIST: 'true' });

    assert.equal(status, 0);
    assert.equal(run().env, env);
});

for (const name of Object.keys(REQUIRED)) {
    test(`fails without a terminal when ${name} is empty`, t => {
        const { status, stderr } = setup(t, { ...REQUIRED, [name]: '' });

        assert.equal(status, 1);
        assert.match(stderr, /^No terminal to answer ".+": fill the empty values in \.env manually\.\n$/);
    });
}

test('asks nothing when only the input is a terminal, like in Ansible', t => {
    const { status, stderr } = setup(t, { ...REQUIRED, OPS: '' }, ['--import', 'data:text/javascript,process.stdin.isTTY=true']);

    assert.equal(status, 1);
    assert.match(stderr, /^No terminal/);
});

function setup(t, values, nodeArgs = []) {
    const project = fs.mkdtempSync(path.join(os.tmpdir(), 'minecraft-setup-'));
    t.after(() => fs.rmSync(project, { recursive: true }));

    const script = path.join(project, 'scripts', 'setup.js');
    const envPath = path.join(project, '.env');
    fs.mkdirSync(path.dirname(script));
    fs.copyFileSync(path.join(__dirname, 'setup.js'), script);

    const example = fs.readFileSync(path.join(__dirname, '..', '.env.example'), 'utf8');
    const env = Object.entries(values).reduce(
        (text, [key, value]) => text.replace(new RegExp(`^${key}=.*$`, 'm'), `${key}=${value}`),
        example,
    );
    fs.writeFileSync(envPath, env);

    const run = () => {
        const { status, stderr } = spawnSync(process.execPath, [...nodeArgs, script], {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        return { status, stderr, env: fs.readFileSync(envPath, 'utf8'), run };
    };
    return run();
}
