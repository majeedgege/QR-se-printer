import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', 'android-app/**/*', 'windows-print-agent/**/*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
