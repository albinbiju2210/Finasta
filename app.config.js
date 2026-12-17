// Only the explicitly requested standalone build profile drops network access.
// Keep Metro available during ordinary development.
module.exports = ({ config }) => {
  const android = { ...config.android, allowBackup: false };
  if (process.env.FINASTA_OFFLINE_RELEASE === '1') {
    if (!android.package) throw new Error('Set an approved Android package in the release workspace.');
    android.blockedPermissions = [...new Set([
      ...(android.blockedPermissions ?? []),
      'android.permission.INTERNET',
      'android.permission.ACCESS_NETWORK_STATE',
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      'android.permission.VIBRATE',
    ])];
  }
  return { ...config, android };
};
