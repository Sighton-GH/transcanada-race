/** Babylon's NullEngine has no texture arrays (buildings are drawn from two); a plain raw texture stands in for one. */
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';

NullEngine.prototype.createRawTexture2DArray = function (data, width, height, _depth, format, generateMipMaps, invertY, samplingMode) {
  return this.createRawTexture(data, width, height, format, generateMipMaps, invertY, samplingMode);
};
