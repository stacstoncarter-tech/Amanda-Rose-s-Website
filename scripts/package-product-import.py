import sys
from pathlib import Path
from zipfile import ZipFile,ZipInfo,ZIP_DEFLATED
root=Path(__file__).resolve().parent.parent
source=root/'extension/product-importer'
if len(sys.argv)==1:
 target=root/'downloads/amanda-rose-product-importer.zip';target.parent.mkdir(exist_ok=True)
 with ZipFile(target,'w') as z:
  for p in sorted(source.iterdir()):
   if not p.is_file():continue
   info=ZipInfo(p.name,(2026,12,7,0,0,0));info.compress_type=ZIP_DEFLATED;info.external_attr=0o644<<16
   z.writestr(info,p.read_bytes())
 print(target.name)
 sys.exit()

# A separate extension for testing previews: the same files, but the person enters the address it opens.
# It is not part of the site. Build it when needed: python3 scripts/package-product-import.py --test <file.zip>
if len(sys.argv)!=3 or sys.argv[1]!='--test':sys.exit('Usage: package-product-import.py [--test <file.zip>]')
test=Path(sys.argv[2]).resolve()
if root in test.parents:sys.exit('Write the test extension outside the site folder.')
live="'https://amanda-rose-website.vercel.app/offer-editor.html"
files={p.name:p.read_bytes() for p in sorted(source.iterdir()) if p.is_file()}
def swap(name,old,new,count=1):
 text=files[name].decode();assert text.count(old)==count,(name,old);files[name]=text.replace(old,new).encode()
swap('popup.js',live,"roseTestTarget()+'/offer-editor.html",2)
swap('popup.html','<h1>Add to Amanda Rose</h1>','<h1>Amanda Rose TEST</h1><label class="small">Preview address<input id="test-address" type="url" maxlength="300" placeholder="https://" style="width:100%"></label><p class="small" id="test-status" role="status"></p>')
swap('popup.html','<script src="popup.js"></script>','<script src="target.js"></script><script src="test-target.js"></script><script src="popup.js"></script>')
swap('manifest.json','"name":"Amanda Rose Product Importer"','"name":"Amanda Rose Importer TEST"')
files['target.js']=(root/'rose-capture-target.js').read_bytes();files['test-target.js']=(root/'extension/test-target.js').read_bytes()
with ZipFile(test,'w') as z:
 for name in sorted(files):
  info=ZipInfo(name,(2026,12,7,0,0,0));info.compress_type=ZIP_DEFLATED;info.external_attr=0o644<<16
  z.writestr(info,files[name])
print(test.name)
