// Chuyển ảnh đang nằm trong database (data:image base64) hoặc trên server (/uploads/*.jpg|png|...)
// lên Cloudinary và thay đường dẫn trong mọi cột text/varchar. Chạy lại an toàn (bỏ qua giá trị đã là URL Cloudinary).
//
//   node scripts/migrate-images-to-cloudinary.js           # chạy thử: chỉ liệt kê
//   node scripts/migrate-images-to-cloudinary.js --apply   # tải lên và cập nhật DB
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { PrismaClient } = require('@prisma/client');
const { uploadMedia } = require('../src/utils/cloudinary');

const prisma = new PrismaClient();
const APPLY = process.argv.includes('--apply');
const UPLOAD_ROOT = path.join(__dirname, '../uploads');

// Ảnh base64 hoặc ảnh local, đứng riêng hoặc nằm trong HTML (src="...")
const IMAGE_RE = /data:image\/(?:png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=]+|\/uploads\/[\w./-]+\.(?:png|jpe?g|gif|webp)/gi;

const cache = new Map(); // cùng một ảnh chỉ tải một lần

const toCloudinary = async (ref) => {
  if (cache.has(ref)) return cache.get(ref);
  let source = ref;
  if (ref.startsWith('/uploads/')) {
    source = path.join(UPLOAD_ROOT, ref.replace(/^\/uploads\//, ''));
    if (!fs.existsSync(source)) {
      console.warn(`   ! bỏ qua, không thấy tệp ${ref}`);
      cache.set(ref, null);
      return null;
    }
  }
  const { url } = await uploadMedia(source, 'image');
  cache.set(ref, url);
  return url;
};

const main = async () => {
  const columns = await prisma.$queryRawUnsafe(`
    SELECT c.table_name, c.column_name
    FROM information_schema.columns c
    JOIN information_schema.columns pk ON pk.table_schema = c.table_schema AND pk.table_name = c.table_name AND pk.column_name = 'id'
    WHERE c.table_schema = 'public' AND c.data_type IN ('text', 'character varying') AND c.table_name <> '_prisma_migrations'`);

  let found = 0;
  let updated = 0;
  for (const { table_name: table, column_name: column } of columns) {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT id, "${column}" AS value FROM "${table}" WHERE "${column}" LIKE '%data:image/%' OR "${column}" ~* '/uploads/[^"'' ]+\\.(png|jpe?g|gif|webp)'`
    );
    for (const row of rows) {
      const refs = [...new Set(row.value.match(IMAGE_RE) || [])];
      if (!refs.length) continue;
      found += refs.length;
      console.log(`${table}.${column} #${row.id}: ${refs.length} ảnh`);
      if (!APPLY) continue;

      let value = row.value;
      for (const ref of refs) {
        const url = await toCloudinary(ref);
        if (url) value = value.split(ref).join(url);
      }
      if (value !== row.value) {
        await prisma.$executeRawUnsafe(`UPDATE "${table}" SET "${column}" = $1 WHERE id = $2`, value, row.id);
        updated += 1;
        console.log('   -> đã cập nhật');
      }
    }
  }

  console.log(APPLY
    ? `Xong: ${cache.size} ảnh đã tải lên, ${updated} dòng được cập nhật.`
    : `Chạy thử: tìm thấy ${found} ảnh. Thêm --apply để tải lên Cloudinary.`);
};

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
