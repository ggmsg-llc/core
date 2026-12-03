// SPDX-License-Identifier: Apache-2.0
import baseConfig from '../../eslint.config.mjs';

const eslintConfig = [
  ...baseConfig,
  {
    ignores: ['**/out-tsc'],
  },
];

export default eslintConfig;
