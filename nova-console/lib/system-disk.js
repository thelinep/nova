'use strict';
/* ===========================================================================
 * NOVA Runtime — free disk space
 *
 * How much room is left on the disk that holds Workstation's data (models,
 * media, the library). The MAATAA chat's System screen shows it, because
 * making video or adding a model can fill a small disk quickly.
 * ========================================================================= */

const fs = require('node:fs');

function diskInfo(dir) {
  const s = fs.statfsSync(dir);
  return { freeBytes: s.bavail * s.bsize, totalBytes: s.blocks * s.bsize, dataDir: dir };
}

module.exports = { diskInfo };
