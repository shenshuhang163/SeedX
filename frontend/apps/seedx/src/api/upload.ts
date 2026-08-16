import { request } from '../utils';
import { getLogoFileRejectReason } from '../utils/logoFile';

export interface UploadLogoResult {
  url: string;
  filename: string;
}

export async function uploadLogo(file: File) {
  const reason = getLogoFileRejectReason(file);
  if (reason === 'size') {
    throw new Error('图标图片不得大于 2MB。');
  }
  if (reason === 'format') {
    throw new Error('仅支持 JPG、PNG、GIF、WebP 格式。');
  }

  const formData = new FormData();
  formData.append('file', file);

  const res = await request<UploadLogoResult>({
    url: '/api/upload/logo',
    method: 'post',
    data: formData,
  });
  return res.data;
}
