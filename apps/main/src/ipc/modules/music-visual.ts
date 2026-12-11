import { IPC_CHANNELS } from '@prism-reel/shared';

import { importProjectImageAsset, listProjectImageAssets, readProjectImageAsset } from '@/core/music-asset-service';
import { readLocalAudioFile, resolveMusicLyrics } from '@/core/music-audio-service';
import { resolveMusicCover, searchMusicCover } from '@/core/music-cover-service';
import {
  appendMusicDirectorMessage,
  clearMusicDirectorMessages,
  commitMusicDirectorTurn,
  createMusicProject,
  deleteMusicProject,
  deleteMusicTemplate,
  getMusicProject,
  listMusicDirectorMessages,
  listMusicProjects,
  listMusicTemplates,
  saveMusicTemplate,
  updateMusicDirectorMessageTrace,
  updateMusicProject,
} from '@/core/music-project-service';

import { handleRendererRequest } from '../renderer';

/**
 * 注册音乐视效项目、个人模板、本地音频读取、自动歌词与 AI 导演历史消息的 IPC 处理器
 */
export const registerMusicVisualHandlers = (): void => {
  handleRendererRequest(IPC_CHANNELS.MUSIC_PROJECTS_LIST, () => listMusicProjects());
  handleRendererRequest(IPC_CHANNELS.MUSIC_PROJECTS_GET, (_win, id: unknown) => getMusicProject(id));
  handleRendererRequest(IPC_CHANNELS.MUSIC_PROJECTS_CREATE, (_win, input: unknown) => createMusicProject(input));
  handleRendererRequest(IPC_CHANNELS.MUSIC_PROJECTS_UPDATE, (_win, input: unknown) => updateMusicProject(input));
  handleRendererRequest(IPC_CHANNELS.MUSIC_PROJECTS_DELETE, (_win, id: unknown) => deleteMusicProject(id));
  handleRendererRequest(IPC_CHANNELS.MUSIC_TEMPLATES_LIST, () => listMusicTemplates());
  handleRendererRequest(IPC_CHANNELS.MUSIC_TEMPLATES_SAVE, (_win, input: unknown) => saveMusicTemplate(input));
  handleRendererRequest(IPC_CHANNELS.MUSIC_TEMPLATES_DELETE, (_win, id: unknown) => deleteMusicTemplate(id));
  handleRendererRequest(IPC_CHANNELS.MUSIC_AUDIO_READ, (_win, localPath: unknown) => readLocalAudioFile(localPath));
  handleRendererRequest(IPC_CHANNELS.MUSIC_LYRICS_RESOLVE, (_win, input: unknown) => resolveMusicLyrics(input));
  handleRendererRequest(IPC_CHANNELS.MUSIC_COVER_RESOLVE, (_win, input: unknown) => resolveMusicCover(input));
  handleRendererRequest(IPC_CHANNELS.MUSIC_COVER_SEARCH, (_win, input: unknown) => searchMusicCover(input));
  handleRendererRequest(IPC_CHANNELS.MUSIC_ASSET_IMPORT_IMAGE, (_win, input: unknown) =>
    importProjectImageAsset(input)
  );
  handleRendererRequest(IPC_CHANNELS.MUSIC_ASSET_READ_IMAGE, (_win, input: unknown) => readProjectImageAsset(input));
  handleRendererRequest(IPC_CHANNELS.MUSIC_ASSET_LIST_IMAGES, (_win, projectId: unknown) =>
    listProjectImageAssets(projectId)
  );
  handleRendererRequest(IPC_CHANNELS.MUSIC_DIRECTOR_LIST_MESSAGES, (_win, projectId: unknown) =>
    listMusicDirectorMessages(projectId)
  );
  handleRendererRequest(IPC_CHANNELS.MUSIC_DIRECTOR_APPEND_MESSAGE, (_win, input: unknown) =>
    appendMusicDirectorMessage(input)
  );
  handleRendererRequest(IPC_CHANNELS.MUSIC_DIRECTOR_COMMIT_TURN, (_win, input: unknown) =>
    commitMusicDirectorTurn(input)
  );
  handleRendererRequest(IPC_CHANNELS.MUSIC_DIRECTOR_UPDATE_MESSAGE_TRACE, (_win, input: unknown) =>
    updateMusicDirectorMessageTrace(input)
  );
  handleRendererRequest(IPC_CHANNELS.MUSIC_DIRECTOR_CLEAR_MESSAGES, (_win, projectId: unknown) =>
    clearMusicDirectorMessages(projectId)
  );
};
