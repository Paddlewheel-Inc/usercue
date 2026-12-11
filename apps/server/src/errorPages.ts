import { db } from "./db";

interface ErrorPageRow {
  not_found_page: number;
  not_found_title: string;
  not_found_message: string;
  error_title: string;
  error_message: string;
}

export interface ErrorPages {
  notFound: { enabled: boolean; title: string; message: string };
  error: { title: string; message: string };
}

const read = db.query<ErrorPageRow>(
  `SELECT not_found_page, not_found_title, not_found_message, error_title, error_message
   FROM workspace WHERE id = 1`,
);
const write = db.query(
  `UPDATE workspace SET not_found_page = ?, not_found_title = ?, not_found_message = ?,
     error_title = ?, error_message = ?
   WHERE id = 1`,
);

export async function errorPages(workspace?: ErrorPageRow): Promise<ErrorPages> {
  const row = workspace ?? (await read.get());
  return {
    notFound: {
      enabled: row?.not_found_page === 1,
      title: row?.not_found_title ?? "",
      message: row?.not_found_message ?? "",
    },
    error: { title: row?.error_title ?? "", message: row?.error_message ?? "" },
  };
}

export async function saveErrorPages(pages: ErrorPages): Promise<ErrorPages> {
  await write.run(
    pages.notFound.enabled ? 1 : 0,
    pages.notFound.title,
    pages.notFound.message,
    pages.error.title,
    pages.error.message,
  );
  return errorPages();
}
