import {NativeModules} from 'react-native';
import RNFS from 'react-native-fs';
import RNFetchBlob from 'react-native-blob-util';
import {getGoogleAccessToken} from '../auth/tokenManager';
import {
  discardDownloadCheckpoint,
  downloadResumable,
} from '../backgroundService/resumableTransfer';

const DRIVE_FOLDER_ID = '1BU_3CfLRw1j6YTd-iYBLXvEDgNo_G2Yj';
const MODEL_DIR = `${RNFS.DocumentDirectoryPath}/sushrota-sa-v13b`;
const COMPLETE_MARKER = `${MODEL_DIR}/.complete`;
const APPROX_TOTAL_BYTES = 188 * 1024 * 1024;

const MODEL_FILES = [
  {
    name: 'sushrota_sanskrit_ctc_int8.onnx',
    sha256: '6a52c782ecbc3cfc389eac2832d069677c587b6693c2ca4e68ea7ad7d59f3e64',
  },
  {
    name: 'preprocessor.onnx',
    sha256: 'aab44917d3d894b2cfa84cffb8ac7ebe04c51540b3f3d565e6a7dc6e2630f859',
  },
  {
    name: 'sanskrit_vocab.json',
    sha256: 'be61d707852a6f8965f15a6cf160c00083e6bea03b6de8e474b9573fd7bb2719',
  },
];

const requireDriveSuccess = (response, action) => {
  const status = Number(response.info?.().status) || 0;
  if (status < 200 || status >= 300) {
    throw new Error(`${action} failed (HTTP ${status})`);
  }
  return response.json();
};

const listModelFiles = async accessToken => {
  const query = `'${DRIVE_FOLDER_ID}' in parents and trashed = false`;
  const url =
    'https://www.googleapis.com/drive/v3/files' +
    `?q=${encodeURIComponent(query)}` +
    '&fields=nextPageToken,files(id,name,size)&pageSize=100';
  const response = await RNFetchBlob.fetch('GET', url, {
    Authorization: `Bearer ${accessToken}`,
  });
  const page = requireDriveSuccess(response, 'Could not list Sanskrit model files');
  if (page.nextPageToken) {
    throw new Error('The Sanskrit model folder has too many files to list safely');
  }

  const required = new Map(MODEL_FILES.map(file => [file.name, file]));
  const found = new Map();
  for (const entry of page.files || []) {
    if (!required.has(entry.name)) continue;
    if (!entry.id || found.has(entry.name)) {
      throw new Error(`Duplicate or invalid model file in Drive folder: ${entry.name}`);
    }
    found.set(entry.name, {
      ...required.get(entry.name),
      id: entry.id,
      size: Number(entry.size) || 0,
    });
  }

  for (const file of MODEL_FILES) {
    if (!found.has(file.name)) {
      throw new Error(`Model file missing or inaccessible in Drive folder: ${file.name}`);
    }
  }
  return MODEL_FILES.map(file => found.get(file.name));
};

const verifiedFileSize = async file => {
  if (!(await RNFS.exists(file.path))) return 0;
  const actual = (await RNFS.hash(file.path, 'sha256')).toLowerCase();
  if (actual !== file.sha256) {
    await RNFS.unlink(file.path).catch(() => {});
    return 0;
  }
  return Number((await RNFS.stat(file.path)).size) || 0;
};

/** Download the three Drive files into the exact private directory ONNX reads. */
export const downloadSanskritModel = async (token, onProgress) => {
  const accessToken = await getGoogleAccessToken();
  const listed = await listModelFiles(accessToken);
  await RNFS.mkdir(MODEL_DIR);

  const files = listed.map(file => ({
    ...file,
    path: `${MODEL_DIR}/${file.name}`,
  }));
  const total = files.reduce((sum, file) => sum + file.size, 0) || APPROX_TOTAL_BYTES;
  let completedBytes = 0;

  // Do not let an old marker make an incomplete/invalid set look ready.
  await RNFS.unlink(COMPLETE_MARKER).catch(() => {});

  for (const file of files) {
    const existingSize = await verifiedFileSize(file);
    if (existingSize > 0) {
      completedBytes += file.size || existingSize;
      onProgress?.(completedBytes, total);
      continue;
    }

    const sourceId = `sanskrit-model-${file.id}`;
    const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media`;
    const result = await downloadResumable({
      sourceId,
      url,
      localPath: file.path,
      headers: {Authorization: `Bearer ${accessToken}`},
      shouldPause: () => NativeModules.AppSetup?.isSetupStopped(token) ?? true,
      onProgress: ({written, total: fileTotal}) => {
        onProgress?.(completedBytes + written, total || completedBytes + fileTotal);
      },
    });

    const downloadedSize = Number((await RNFS.stat(file.path)).size) || 0;
    if (file.size > 0 && downloadedSize !== file.size) {
      await discardDownloadCheckpoint(sourceId, file.path);
      await RNFS.unlink(file.path).catch(() => {});
      throw new Error(`Downloaded model file has an unexpected size: ${file.name}`);
    }
    const actual = (await RNFS.hash(file.path, 'sha256')).toLowerCase();
    if (actual !== file.sha256) {
      await discardDownloadCheckpoint(sourceId, file.path);
      await RNFS.unlink(file.path).catch(() => {});
      throw new Error(`Downloaded model file failed verification: ${file.name}`);
    }

    completedBytes += file.size || result.written || downloadedSize;
    onProgress?.(completedBytes, total);
  }

  if (await NativeModules.AppSetup?.isSetupStopped(token)) {
    throw new Error('Model download paused for setup retry');
  }
  const temporaryMarker = `${COMPLETE_MARKER}.tmp`;
  await RNFS.writeFile(temporaryMarker, 'ready', 'utf8');
  await RNFS.moveFile(temporaryMarker, COMPLETE_MARKER);
  onProgress?.(total, total);
};

export const reportModelProgress = (token, read, total) => {
  NativeModules.AppSetup?.updateSetupProgress(
    token,
    'model',
    total > 0 ? Math.min(100, Math.floor((read / total) * 100)) : 0,
    read,
    total,
  );
};
