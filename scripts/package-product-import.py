from pathlib import Path
from zipfile import ZipFile,ZipInfo,ZIP_DEFLATED
root=Path(__file__).resolve().parent.parent
source=root/'extension/product-importer'
target=root/'downloads/amanda-rose-product-importer.zip';target.parent.mkdir(exist_ok=True)
with ZipFile(target,'w') as z:
 for p in sorted(source.iterdir()):
  if not p.is_file():continue
  info=ZipInfo(p.name,(2026,12,7,0,0,0));info.compress_type=ZIP_DEFLATED;info.external_attr=0o644<<16
  z.writestr(info,p.read_bytes())
print(target.name)
