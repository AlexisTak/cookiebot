const fs = require('node:fs');
const path = require('node:path');
const { schemaFields } = require('../helpers/schemaFields');

// The dashboard is a separate npm project with its own copy of every Mongoose schema it touches
// (dashboard/lib/models/*.ts). Nothing at runtime forces the two definitions to agree: a field added
// on one side only means either a write the bot never reads, or a read the dashboard never fills.
// This test is the thing that forces them to agree.
const BOT_MODELS = path.join(__dirname, '..', '..', 'models');
const DASHBOARD_MODELS = path.join(__dirname, '..', '..', 'dashboard', 'lib', 'models');

function readFields(file) {
    return schemaFields(fs.readFileSync(file, 'utf8'));
}

// Each dashboard model mirrors the bot model of the same name: Guild.ts <-> GuildSchema.js.
const pairs = fs.readdirSync(DASHBOARD_MODELS)
    .filter(file => file.endsWith('.ts'))
    .map(file => {
        const name = path.basename(file, '.ts');
        return {
            name,
            dashboard: path.join(DASHBOARD_MODELS, file),
            bot: path.join(BOT_MODELS, `${name}Schema.js`),
        };
    });

describe('bot and dashboard schemas stay in sync', () => {
    test('every dashboard model mirrors a bot model', () => {
        const orphans = pairs.filter(pair => !fs.existsSync(pair.bot)).map(pair => pair.name);

        expect(orphans).toEqual([]);
    });

    test.each(pairs.map(pair => [pair.name, pair]))('%s has the same fields on both sides', (_name, pair) => {
        const botFields = readFields(pair.bot).sort();
        const dashboardFields = readFields(pair.dashboard).sort();

        expect(dashboardFields).toEqual(botFields);
    });
});
