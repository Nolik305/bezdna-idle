/*---- IP клиента за реверс-прокси ----
   По нему считается rate limit, поэтому он обязан быть тем, что виден nginx, а не
   тем, что написано в заголовке. Список X-Forwarded-For устроен так, что его
   начинает клиент: `X-Forwarded-For: 1.2.3.4` долетает первым элементом, а nginx
   (proxy_add_x_forwarded_for) лишь дописывает настоящего пира в конец. Брать
   первый элемент = отдавать ключ лимита под контроль атакующему, и тогда 600
   запросов в минуту превращаются в сколько угодно, достаточно менять заголовок.
*/

type HeaderBag = Record<string, string | string[] | undefined>;

function single(header: string | string[] | undefined): string {
  return Array.isArray(header) ? header[0] || "" : header || "";
}

/**
 * @param trustProxy false — ходить только сокету (прямое exposure без прокси).
 */
export function clientIpOf(
  headers: HeaderBag,
  socketAddress?: string,
  trustProxy = true,
): string {
  const socket = socketAddress?.trim() || "unknown";
  if (!trustProxy) return socket;
  // X-Real-IP ставится самим nginx из $remote_addr, клиентом он перезаписывается
  // только если прокси его не трогает — тогда следующий блок всё равно прав.
  const real = single(headers["x-real-ip"]).trim();
  if (real) return real;
  const last = single(headers["x-forwarded-for"]).split(",").pop()?.trim();
  return last || socket;
}
