import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  {
    // Artefacts et dépendances : jamais lintés.
    ignores: ['**/dist/**', '**/node_modules/**', '**/*.d.ts', 'coverage/**'],
  },

  js.configs.recommended,

  // `recommendedTypeChecked` donne à ESLint l'accès au type-checker. C'est ce
  // qui permet `no-floating-promises` : une promesse non attendue (un
  // `redis.publish()` sans `await`) est un bug silencieux, et ce projet est
  // presque entièrement asynchrone. Le coût en temps d'analyse est assumé.
  ...tseslint.configs.recommendedTypeChecked,

  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // CLAUDE.md : « jamais de catch vide ». La règle de base autorise un
      // catch vide si le paramètre est nommé ; on exige un corps.
      'no-empty': ['error', { allowEmptyCatch: false }],

      // CLAUDE.md : « ne jamais logger un token ». Ne se vérifie pas
      // statiquement, mais un `console.log` oublié est le vecteur le plus
      // courant — le logger centralisé (pino) est le seul chemin autorisé.
      'no-console': 'error',

      // Un `any` explicite désarme le typecheck sur le chemin où il apparaît.
      // Erreur plutôt qu'avertissement : un avertissement toléré s'accumule.
      '@typescript-eslint/no-explicit-any': 'error',

      // Les casts `as` et `satisfies` ne valident rien à l'exécution. Trois
      // bugs du sous-projet mod-logs venaient de là. On ne peut pas interdire
      // `as`, mais on interdit les assertions inutiles, qui le banalisent.
      '@typescript-eslint/no-unnecessary-type-assertion': 'error',

      // `ignoreRestSiblings` autorise l'omission par déstructuration
      // (`const { NODE_ENV, ...rest } = env`) : la variable doit être nommée
      // pour retirer la clé, elle n'est pas censée être lue.
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
    },
  },

  {
    // Les tests montent des doubles partiels : le cast vers le type réel est
    // leur outil normal, et `any` y sert à modéliser des entrées invalides
    // qu'un appelant typé ne pourrait pas produire. `require-await` est levé
    // car un mock asynchrone sans `await` est la forme normale d'un stub.
    files: ['**/*.test.ts', '**/*.test-d.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/require-await': 'off',
      '@typescript-eslint/unbound-method': 'off',
    },
  },

  {
    // Fichiers de config à la racine d'un package : hors des `include` de leur
    // tsconfig, donc le type-checker ne peut pas les analyser.
    files: ['eslint.config.js', '**/vitest.config.ts'],
    ...tseslint.configs.disableTypeChecked,
  },

  // En dernier : neutralise les règles de style qui entreraient en conflit
  // avec Prettier. L'ordre compte, ce bloc doit rester le dernier.
  prettier,
);
