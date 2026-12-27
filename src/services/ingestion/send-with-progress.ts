/**
 * Envío con porcentaje (EARS-DOC-001). `fetch` no informa del progreso de subida, por eso se usa XMLHttpRequest;
 * devuelve un `Response` para que quien llama trate los errores igual que antes.
 * `withCredentials` queda en false: hacia otro origen (Storage) no viajan cookies, solo el token de la URL.
 */
export function sendWithProgress(
  url: string,
  options: { method: "PUT" | "POST"; body: XMLHttpRequestBodyInit; headers?: Record<string, string> },
  onProgress: (percent: number) => void,
  Xhr: typeof XMLHttpRequest = XMLHttpRequest,
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const xhr = new Xhr();
    xhr.open(options.method, url);
    for (const [name, value] of Object.entries(options.headers ?? {})) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress(Math.min(100, Math.floor((event.loaded / event.total) * 100)));
    };
    // bytes enviados: la fase siguiente empieza aquí, no cuando el servidor contesta
    xhr.upload.onload = () => onProgress(100);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) onProgress(100);
      const empty = [204, 205, 304].includes(xhr.status);
      resolve(new Response(empty ? null : xhr.responseText, { status: xhr.status }));
    };
    xhr.onerror = xhr.onabort = () => reject(new Error("network"));
    xhr.send(options.body);
  });
}
