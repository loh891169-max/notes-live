export function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function fileName(title: string, extension: string) {
  return `${title.replace(/[\\/:*?"<>|]+/g, '').trim() || 'notebook'}.${extension}`;
}
