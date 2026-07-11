const { schemaFields } = require('./schemaFields');

describe('schemaFields', () => {
    test('reads the top-level field names of a schema definition', () => {
        const source = `
            const triggerSchema = new Schema({
                guildId: { type: String, required: true },
                trigger: { type: String, required: true },
            });
        `;

        expect(schemaFields(source)).toEqual(['guildId', 'trigger']);
    });

    // Nested definitions (warnThresholds, levelRoles) must not leak their inner keys into the
    // comparison, or the parity check would report differences that do not exist.
    test('ignores keys nested inside a field definition', () => {
        const source = `
            const guildSchema = new Schema({
                guildId: { type: String, required: true },
                warnThresholds: {
                    type: [
                        {
                            _id: false,
                            count: { type: Number, required: true },
                        },
                    ],
                    default: [],
                },
                muteRoleId: { type: String, default: null },
            });
        `;

        expect(schemaFields(source)).toEqual(['guildId', 'warnThresholds', 'muteRoleId']);
    });

    // Both codebases annotate fields inline; a comment must not be mistaken for a field name.
    test('ignores comments between fields', () => {
        const source = `
            const caseSchema = new Schema({
                // Snowflakes stored as strings — exceed JS safe integer limit
                userId: { type: String, required: true },
                duration: { type: String, default: null }, // e.g. "7d"
                /* block */
                createdAt: { type: Date, default: Date.now },
            });
        `;

        expect(schemaFields(source)).toEqual(['userId', 'duration', 'createdAt']);
    });

    test('handles the typed form used by the dashboard', () => {
        const source = `
            const triggerSchema = new Schema<TriggerDoc>({
              guildId:  { type: String, required: true },
              response: { type: String, required: true },
            });
        `;

        expect(schemaFields(source)).toEqual(['guildId', 'response']);
    });
});
