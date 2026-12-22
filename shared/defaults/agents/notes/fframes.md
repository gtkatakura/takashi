# fframes videos

Setup for the fframes-video skill. After `cargo fframes new`, patch in the fork below so the Vulkan GPU decode fix is used (upstream dmtrKovalenko/fframes#260, until it merges). Add to the project's `Cargo.toml`:

```toml
[patch.crates-io]
fframes = { git = "https://github.com/gtkatakura/fframes", branch = "vulkan-video-gpu-decode" }
fframes-media = { git = "https://github.com/gtkatakura/fframes", branch = "vulkan-video-gpu-decode" }
fframes_skia_renderer = { git = "https://github.com/gtkatakura/fframes", branch = "vulkan-video-gpu-decode" }
fframes_native_player = { git = "https://github.com/gtkatakura/fframes", branch = "vulkan-video-gpu-decode" }
fframes-media-dir-macro = { git = "https://github.com/gtkatakura/fframes", branch = "vulkan-video-gpu-decode" }
```

- Use the GPU setup from the skill's references/api.md §backend: feature `vulkan` on `fframes`, `vulkan-video` on `fframes_skia_renderer`, `SkiaVulkanCtx::new_shared_with_encoder`, `h264_vulkan`.
- Build with `PATH=$HOME/.local/bin:$PATH CPATH=$HOME/.local/share/vulkan-headers/include`.
- Drop the `h264` feature (x264 ABI mismatch, upstream #192).
- The fork is on 1.4.1. If cargo says the patch was not used, the scaffold pinned a newer version: pin `=1.4.1`, or rebase the fork.
