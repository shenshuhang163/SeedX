import { request } from '../utils';

export interface UploadLogoResult {
  url: string;
  filename: string;
}

export async function uploadLogo(file: File) {
  const formData = new FormData();
  formData.append('file', file);

  const res = await request<UploadLogoResult>({
    url: '/api/upload/logo',
    method: 'post',
    data: formData,
  });
  return res.data;
}
