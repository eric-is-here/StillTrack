fn main() {
    println!("cargo:rerun-if-changed=dist");
    println!("cargo:rerun-if-changed=demo");
    std::fs::create_dir_all("dist").unwrap();
}
