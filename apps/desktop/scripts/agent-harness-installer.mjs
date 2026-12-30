/** NSIS settings that keep the Agent Harness installer away from DeepSeek Harness data. */

/**
 * Wrap the shared installer include with variant-owned directories.
 * Without these, removing user data would also delete the DeepSeek Harness home and settings.
 * @param {string} buildDirectory Prepared installer resources of this target.
 * @param {string} installer Shared installer include.
 * @returns {string} NSIS include for the variant.
 */
export function agentHarnessInstaller(buildDirectory, installer) {
  return [
    `!define INSTALLER_BUILD_DIR "${buildDirectory}"`,
    '!define DSH_VARIANT_HOME "~/.dsh-agent-harness"',
    '!define DSH_VARIANT_CACHE "$LOCALAPPDATA\\agent-harness-updater"',
    '!define DSH_INSTALLER_LOG_DIR "$LOCALAPPDATA\\agent-harness-updater\\installer-logs"',
    `!include "${installer}"`,
    '',
  ].join('\n')
}
