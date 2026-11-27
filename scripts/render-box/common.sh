# Shared settings for the render-box helper scripts (sourced, not run).
RB_HOST="${RENDER_BOX_HOST:?set RENDER_BOX_HOST to your render PC, e.g. you@<your-pc>.ts.net}"
RB_ROOT_WIN='E:\ComfyUI_windows_portable'
RB_RUNNER_WIN="$RB_ROOT_WIN"'\_runner'
RB_RUNNER_SCP='E:/ComfyUI_windows_portable/_runner'
RB_PY_WIN="$RB_ROOT_WIN"'\python_embeded\python.exe'
RB_RESULTS="${RENDER_TESTS_DIR:-$HOME/StoryTown/render-tests}"
RB_SSH_OPTS=(-o BatchMode=yes -o ConnectTimeout=15 -o LogLevel=ERROR)

rb_ssh() { ssh "${RB_SSH_OPTS[@]}" "$RB_HOST" "$@"; }
rb_scp() { scp "${RB_SSH_OPTS[@]}" -q "$@"; }
rb_name_ok() { [[ "$1" =~ ^[A-Za-z0-9._-]{1,60}$ ]] || { echo "bad batch name: '$1'" >&2; exit 2; }; }
