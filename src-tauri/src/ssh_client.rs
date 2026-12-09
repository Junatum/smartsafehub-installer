//! Fixed recovery SSH tools. Windows binaries are embedded at build time, never downloaded at runtime.
use std::{fs, path::{Path, PathBuf}, process::Command};

pub struct Workspace {
    path: PathBuf,
    #[cfg(windows)]
    locks: Vec<fs::File>,
}
impl Workspace {
    pub fn new() -> Result<Self,String> {
        let mut random=[0u8;16];
        getrandom::fill(&mut random).map_err(|_| "SSH 보안 난수 생성 실패")?;
        let name=format!("SmartSafeHub-SSH-{}",random.iter().map(|b|format!("{b:02x}")).collect::<String>());
        #[cfg(windows)]
        {
            let path=windows::private_dir(&name)?;
            let mut workspace=Self {path,locks:Vec::new()};
            windows::extract(&mut workspace)?;
            Ok(workspace)
        }
        #[cfg(not(windows))]
        {
            use std::os::unix::fs::DirBuilderExt;
            let path=std::env::temp_dir().join(name);
            fs::DirBuilder::new().mode(0o700).create(&path).map_err(|_| "SSH 임시 디렉터리 생성 실패")?;
            Ok(Self {path})
        }
    }
    pub fn path(&self)->&Path { &self.path }
    pub fn command(&self, name:&str)->Result<Command,String> {
        if !matches!(name,"ssh"|"ssh-keygen") {return Err("지원하지 않는 SSH 도구".into());}
        #[cfg(windows)]
        let program=self.path.join(format!("{name}.exe"));
        #[cfg(not(windows))]
        let program=Path::new("/usr/bin").join(name);
        if !program.is_file() {return Err("SSH 클라이언트를 준비하지 못했습니다.".into());}
        let mut cmd=Command::new(program);
        cmd.current_dir(&self.path);
        #[cfg(windows)]
        {
            // Never search caller-controlled PATH or current directory for another executable/DLL.
            let system=windows::system_dir()?;
            let path=std::env::join_paths([self.path.as_path(),system.as_path()]).map_err(|_| "SSH 실행 경로 오류")?;
            cmd.env("PATH",path);
        }
        Ok(cmd)
    }
}
impl Drop for Workspace {
    fn drop(&mut self) {
        #[cfg(windows)]
        self.locks.clear();
        let _=fs::remove_dir_all(&self.path);
    }
}

#[cfg(windows)]
pub(crate) fn windows_system_dir()->Result<PathBuf,String>{windows::system_dir()}

#[cfg(windows)]
pub fn notices()->String {windows::notices()}
#[cfg(not(windows))]
pub fn notices()->String {String::new()}

#[cfg(windows)]
mod windows {
    use super::*;
    use std::{ffi::{c_void,OsString},io::{Read,Seek,Write},os::windows::{ffi::{OsStrExt,OsStringExt},fs::{MetadataExt,OpenOptionsExt}},ptr};
    include!(concat!(env!("OUT_DIR"),"/openssh-files.rs"));
    #[repr(C)]
    struct Guid {a:u32,b:u16,c:u16,d:[u8;8]}
    const PROGRAM_FILES:Guid=Guid{a:0x905e63b6,b:0xc1bf,c:0x494e,d:[0xb2,0x9c,0x65,0xb7,0x32,0xd3,0xd2,0x1a]};
    #[repr(C)]
    struct SecurityAttributes {length:u32,descriptor:*mut c_void,inherit:i32}
    #[link(name="shell32")]
    extern "system" {fn SHGetKnownFolderPath(id:*const Guid,flags:u32,token:*mut c_void,path:*mut *mut u16)->i32;}
    #[link(name="ole32")]
    extern "system" {fn CoTaskMemFree(value:*mut c_void);}
    #[link(name="advapi32")]
    extern "system" {fn ConvertStringSecurityDescriptorToSecurityDescriptorW(text:*const u16,revision:u32,descriptor:*mut *mut c_void,size:*mut u32)->i32;}
    #[link(name="kernel32")]
    extern "system" {
        fn CreateDirectoryW(path:*const u16,attributes:*const SecurityAttributes)->i32;
        fn LocalFree(value:*mut c_void)->*mut c_void;
        fn GetSystemDirectoryW(path:*mut u16,size:u32)->u32;
    }
    fn wide(value:&std::ffi::OsStr)->Vec<u16>{value.encode_wide().chain(Some(0)).collect()}
    pub(super) fn system_dir()->Result<PathBuf,String>{
        let mut buffer=vec![0u16;32768];
        let size=unsafe{GetSystemDirectoryW(buffer.as_mut_ptr(),buffer.len() as u32)} as usize;
        if size==0||size>=buffer.len(){return Err("Windows 시스템 경로 확인 실패".into());}
        Ok(PathBuf::from(OsString::from_wide(&buffer[..size])))
    }
    fn program_files()->Result<PathBuf,String>{
        let mut raw=ptr::null_mut();
        let hr=unsafe{SHGetKnownFolderPath(&PROGRAM_FILES,0,ptr::null_mut(),&mut raw)};
        if hr<0 || raw.is_null(){if !raw.is_null(){unsafe{CoTaskMemFree(raw.cast())}};return Err("Windows 프로그램 경로 확인 실패".into());}
        let path=unsafe{
            let mut len=0;while *raw.add(len)!=0 {len+=1;}
            let result=PathBuf::from(OsString::from_wide(std::slice::from_raw_parts(raw,len)));
            CoTaskMemFree(raw.cast());result
        };
        if !path.is_absolute(){return Err("Windows 프로그램 경로 오류".into());}
        // Reject redirected/reparse ancestors rather than writing elevated files through them.
        for ancestor in path.ancestors(){
            let meta=fs::symlink_metadata(ancestor).map_err(|_| "Windows 프로그램 경로 검사 실패")?;
            if !meta.is_dir() || meta.file_attributes()&0x400!=0 {return Err("Windows 프로그램 경로가 안전하지 않습니다.".into());}
        }
        Ok(path)
    }
    pub(super) fn private_dir(name:&str)->Result<PathBuf,String>{
        let path=program_files()?.join(name);
        // Create atomically with a protected DACL, not by tightening permissions after creation.
        // Only administrators and SYSTEM can access the directory and its inherited children.
        let sddl=wide(std::ffi::OsStr::new("O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)"));
        let mut descriptor=ptr::null_mut();
        if unsafe{ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl.as_ptr(),1,&mut descriptor,ptr::null_mut())}==0{return Err("SSH 폴더 보안 설정 실패".into());}
        let attrs=SecurityAttributes{length:std::mem::size_of::<SecurityAttributes>() as u32,descriptor,inherit:0};
        let result=unsafe{CreateDirectoryW(wide(path.as_os_str()).as_ptr(),&attrs)};
        unsafe{LocalFree(descriptor)};
        if result==0{return Err("내장 SSH 보안 폴더를 만들지 못했습니다. 관리자 권한을 확인하세요.".into());}
        Ok(path)
    }
    pub(super) fn extract(workspace:&mut Workspace)->Result<(),String>{
        for &(name,bytes) in FILES {
            let path=workspace.path.join(name);
            // Exclusive creation; verify actual disk bytes before holding a read-only sharing lock.
            let mut file=fs::OpenOptions::new().write(true).create_new(true).share_mode(0).open(&path).map_err(|_| "내장 SSH 파일 준비 실패")?;
            file.write_all(bytes).and_then(|_|file.sync_all()).map_err(|_| "내장 SSH 파일 기록 실패")?;
            drop(file);
            let mut locked=fs::OpenOptions::new().read(true).share_mode(1).open(&path).map_err(|_| "내장 SSH 파일 잠금 실패")?;
            let mut actual=Vec::new();
            Read::by_ref(&mut locked).take(bytes.len() as u64+1).read_to_end(&mut actual).map_err(|_| "내장 SSH 파일 검사 실패")?;
            if actual!=bytes{return Err("내장 SSH 파일 무결성 오류".into());}
            locked.rewind().map_err(|_| "내장 SSH 파일 검사 실패")?;
            workspace.locks.push(locked);
        }
        Ok(())
    }
    pub(super) fn notices()->String {
        FILES.iter().filter(|(name,_)|matches!(*name,"license.txt"|"notice.txt")).map(|(name,bytes)|format!("{name}\n{}",String::from_utf8_lossy(bytes))).collect::<Vec<_>>().join("\n\n")
    }
}

#[cfg(all(test,windows))]
mod tests {
    use super::*;
    #[test]
    fn embedded_client_smoke() {
        // Windows native CI runs with administrator rights; no external SSH or network needed.
        let workspace=Workspace::new().expect("prepare embedded client (elevated Windows required)");
        let path=workspace.path().to_owned();
        assert!(workspace.command("sshd").is_err());
        let version=workspace.command("ssh").unwrap().arg("-V").output().expect("run embedded ssh");
        assert!(version.status.success());
        assert!(String::from_utf8_lossy(&version.stderr).contains("OpenSSH"));
        let key=workspace.command("ssh-keygen").unwrap().args(["-q","-t","ed25519","-N","","-f","client"]).output().expect("run embedded keygen");
        assert!(key.status.success(), "embedded key generation failed");
        let public=fs::read_to_string(path.join("client.pub")).unwrap();
        assert!(public.starts_with("ssh-ed25519 "));
        let loaded=workspace.command("ssh-keygen").unwrap().args(["-y","-f","client"]).output().expect("read private key");
        assert!(loaded.status.success(), "embedded private key permissions failed");
        assert_eq!(String::from_utf8_lossy(&loaded.stdout).split_whitespace().nth(1),public.split_whitespace().nth(1));
        assert!(!notices().is_empty());
        assert!(fs::OpenOptions::new().write(true).open(path.join("ssh.exe")).is_err());
        drop(workspace);
        assert!(!path.exists());
    }
}
