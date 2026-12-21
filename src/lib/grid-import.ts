/**
 * 居委会批量导入楼栋/住户用的 CSV 解析。
 * 不引入第三方库：支持 BOM、CRLF、引号包裹的逗号与换行。
 */

export interface GridImportRow {
  building: string;
  unit: string;
  room: string;
  name: string;
  phone_tail: string;
  role?: string;
  invite_code?: string;
}

export interface GridCsvParseResult {
  rows: GridImportRow[];
  errors: string[];
}

export const GRID_CSV_HEADERS = ["楼栋", "单元", "房号", "户主姓名", "手机尾号"];

export const GRID_CSV_TEMPLATE = [
  GRID_CSV_HEADERS.join(","),
  "1号楼,1,101,张大爷,1234",
  "1号楼,1,102,李阿姨,5678",
  "2号楼,2,201,王师傅,",
].join("\r\n");

export function parseCsv(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (char === "\n") {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = "";
    } else if (char !== "\r") {
      cell += char;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    rows.push(row);
  }
  return rows.filter((item) => item.some((value) => value.length > 0));
}

/** 把“3”“3栋”“3号楼”“3号楼2单元”统一成 1—6 号楼；不合法返回 null */
export function normalizeBuildingName(value: unknown): string | null {
  const text = String(value ?? "").trim();
  const match = text.match(/^([1-6])\s*(号楼|栋|幢)?/);
  if (!match) return null;
  return `${match[1]}号楼`;
}

export function parseGridCsv(text: string): GridCsvParseResult {
  const table = parseCsv(text);
  const errors: string[] = [];
  if (table.length === 0) return { rows: [], errors: ["文件是空的，请先下载模板再填写。"] };

  const header = table[0].map((cell) => cell.replace(/\s/g, ""));
  const hasHeader = header.some((cell) => cell.includes("楼栋"));
  const indexOf = (name: string, fallback: number) => {
    const found = header.findIndex((cell) => cell.includes(name));
    return found >= 0 ? found : fallback;
  };
  const columns = hasHeader
    ? {
        building: indexOf("楼栋", 0),
        unit: indexOf("单元", 1),
        room: indexOf("房号", 2),
        name: indexOf("姓名", 3),
        phone: indexOf("手机", 4),
        role: indexOf("角色", -1),
        invite: indexOf("邀请码", -1),
      }
    : { building: 0, unit: 1, room: 2, name: 3, phone: 4, role: -1, invite: -1 };

  const rows: GridImportRow[] = [];
  table.slice(hasHeader ? 1 : 0).forEach((line, index) => {
    const lineNo = index + (hasHeader ? 2 : 1);
    const name = (line[columns.name] ?? "").trim();
    if (!name) {
      errors.push(`第 ${lineNo} 行缺少户主姓名，已跳过。`);
      return;
    }
    const building = normalizeBuildingName(line[columns.building]);
    if (!building) {
      errors.push(`第 ${lineNo} 行楼栋“${line[columns.building] ?? ""}”无法识别（支持 1—6 号楼）。`);
      return;
    }
    const phoneTail = (line[columns.phone] ?? "").replace(/\D/g, "").slice(-4);
    const role = columns.role >= 0 ? (line[columns.role] ?? "").trim().slice(0, 20) : "";
    const inviteCode = columns.invite >= 0 ? (line[columns.invite] ?? "").trim().toUpperCase().slice(0, 32) : "";
    rows.push({
      building,
      unit: (line[columns.unit] ?? "").trim(),
      room: (line[columns.room] ?? "").trim(),
      name,
      phone_tail: phoneTail,
      ...(role ? { role } : {}),
      ...(inviteCode ? { invite_code: inviteCode } : {}),
    });
  });

  if (rows.length > 200) {
    errors.push(`一次最多导入 200 户，本次只取前 200 户。`);
    rows.length = 200;
  }
  return { rows, errors };
}
