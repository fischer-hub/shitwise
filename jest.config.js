module.exports = {
  preset: 'react-native',
  // server/ runs on Node's own test runner (npm run test:server).
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/server/'],
};
