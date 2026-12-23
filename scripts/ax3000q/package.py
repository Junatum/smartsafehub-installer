"""Prepare a new isolated Q6 directory from the original Q5 builder."""
import hashlib
from pathlib import Path
import shutil
import sys

root = Path(__file__).resolve().parent
source, dest = map(Path, sys.argv[1:])
names = ['build.sh','verify.py','test.py','inspect.sh','inspect_test.py','firmware-feed.py','recovery-rom.py']
expected = {'inspect.sh': 'bef5bad56612f06d57e1a3098f26186c5dc2e7dc276ddcb158fc102f266f3c31', 'recovery-rom.py': '7c702774f4a1312927cc28155e107e72def6ae2a86ad04568ac1c1c135bd997a', 'test.py': '7b92b7d97ca73a5edfbd50864171bd0021d5d2f65ac2a844fca133543cbc09a6', 'verify.py': 'b90bfd2c388733cd16902f1d89ab2e7f4127d3108f38557abb440e51c309aa62', 'inspect_test.py': '5655047a488367e0ab4f585170dfcf77481f5802c0a7b572e28e140c748985e3', 'firmware-feed.py': 'c37a24af0e8fce27f38b5b99a8fb627d3434ebf7f099c304bc729a5e5c1d3542', 'build.sh': '168ba209cfc503b79af724a36fda1afc61affbf604aabd4cf73aa295cf98ecc5'}
for name in names:
    if hashlib.sha256((source/name).read_bytes()).hexdigest()!=expected[name]:
        raise SystemExit("Unexpected Q5 file: "+name)
dest.mkdir(mode=0o700)
for name in names:
    shutil.copy2(source/name, dest/name)
files={'35_q_once':'lib/preinit/35_q_once','q-link':'www/cgi-bin/q-link','q-control':'usr/libexec/q-control'}
script=(source/'build.sh').read_text()
stage=''
for name,target in files.items():
    shutil.copy2(root/name,dest/name)
    stage+=f'  install -D -m 0755 "$HERE/{name}" "$OVERLAY_DIR/{target}"\n'
script=script.replace('  reject_regulatory_overlay "$OVERLAY_DIR"',stage+'  reject_regulatory_overlay "$OVERLAY_DIR"')
script=script.replace('BUILD_ID="$(date', '[ "$OPENWRT_GIT_SHORT_SHA" = 252b729f6060 ] || { echo "Unsupported Q6 revision"; exit 1; }\nBUILD_ID="$(date')
assert script.count('install -D -m 0755 "$HERE/q-control"')==1
(dest/'build.sh').write_text(script)
script=(source/'verify.py').read_text()
script=script.replace("        print('PASS: r5 ROM CGI",f"""        require((kernel,root)==(36,52), 'Unapproved LEB layout')
        for name,target in {files!r}.items():
            require(subprocess.check_output(['unsquashfs','-cat',squash,target]) == (Path(__file__).parent/name).read_bytes(), target)
        hook=subprocess.check_output(['unsquashfs','-cat',squash,'lib/preinit/40_run_failsafe_hook'])
        require(b'FAILSAFE' in hook and b'boot_hook_add preinit_main run_failsafe_hook' in hook, 'Missing Failsafe')
        (out/'q6.pin').write_text(' '.join([build_id,hashlib.sha256(raw).hexdigest(),hashlib.sha256(upgrade).hexdigest()]) + '\\n')
        print('PASS: Q6 + r5 ROM CGI""")
assert script.count("out/'q6.pin'")==1
(dest/'verify.py').write_text(script)
# Keep the Q5 negative cases while exercising a matching Q6 payload and all ROM files.
script=(source/'test.py').read_text()
script=script.replace("bytes.fromhex('d00dfeed')","bytes.fromhex('d00dfeed').ljust(36*126976,b'x')").replace("('root',root)","('root',root.ljust(52*126976,b'x'))")
script=script.replace('            return json.dumps(rom)',"""            if args[-1]=='lib/preinit/40_run_failsafe_hook':
                return b'FAILSAFE boot_hook_add preinit_main run_failsafe_hook'
            name=Path(args[-1]).name
            if name in ('q-link','q-control','35_q_once'):
                return (Path(__file__).parent/name).read_bytes()
            return json.dumps(rom)""")
(dest/'test.py').write_text(script)
