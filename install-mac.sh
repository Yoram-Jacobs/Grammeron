#!/usr/bin/env bash
set -euo pipefail

REPO="Yoram-Jacobs/Grammeron"
API_URL="https://api.github.com/repos/${REPO}/releases/latest"
APP_DEST="/Applications/Grammeron.app"
TMPDIR_WORK="$(mktemp -d)"

cleanup() {
  if [ -n "${MOUNT_POINT:-}" ] && mount | grep -q "${MOUNT_POINT}"; then
    hdiutil detach "${MOUNT_POINT}" -quiet || true
  fi
  rm -rf "${TMPDIR_WORK}"
}
trap cleanup EXIT

ARCH_RAW="$(uname -m)"
if [ "${ARCH_RAW}" = "arm64" ]; then
  ARCH_KEY="arm64"
else
  ARCH_KEY="x64"
fi

echo "Checking latest Grammeron release from GitHub (${REPO}) for macOS (${ARCH_KEY})..."
RELEASE_JSON="$(curl -fsSL -H "User-Agent: Grammeron-Installer" -H "Accept: application/vnd.github+json" "${API_URL}")"

find_asset_url() {
  local pattern="$1"
  printf '%s\n' "${RELEASE_JSON}" \
    | grep -Eo 'https://github\.com/[^"]+' \
    | grep -E "${pattern}" \
    | head -n 1 || true
}

DMG_URL="$(find_asset_url "Grammeron.*(${ARCH_KEY}|universal).*\.dmg$")"
if [ -z "${DMG_URL}" ]; then
  DMG_URL="$(find_asset_url 'Grammeron.*\.dmg$')"
fi

MAC_ZIP_URL="$(find_asset_url "Grammeron.*(${ARCH_KEY}|mac).*\.zip$")"

verify_sha256_if_available() {
  local file_path="$1"
  local file_name="$2"
  local sum_urls
  sum_urls="$(printf '%s\n' "${RELEASE_JSON}" | grep -Eo 'https://github\.com/[^"]+' | grep -E 'SHA256SUMS.*\.txt$' || true)"
  if [ -z "${sum_urls}" ]; then
    return 0
  fi
  local idx=0
  local sum_url
  while IFS= read -r sum_url; do
    [ -z "${sum_url}" ] && continue
    idx=$((idx + 1))
    local sum_file="${TMPDIR_WORK}/SHA256SUMS-${idx}.txt"
    curl -fsSL -H "User-Agent: Grammeron-Installer" "${sum_url}" -o "${sum_file}"
    local expected
    expected="$(awk -v name="${file_name}" '$2 == name { print tolower($1); exit }' "${sum_file}")"
    if [ -n "${expected}" ]; then
      local actual
      actual="$(shasum -a 256 "${file_path}" | awk '{ print tolower($1) }')"
      if [ "${actual}" != "${expected}" ]; then
        echo "ERROR: SHA-256 verification failed for ${file_name} (expected ${expected}, got ${actual})." >&2
        exit 1
      fi
      echo "Verified SHA-256 for ${file_name}: ${actual}"
      return 0
    fi
  done <<< "${sum_urls}"
}

install_app_bundle() {
  local src_app="$1"
  echo "Installing Grammeron.app to /Applications..."
  if [ -w "/Applications" ]; then
    rm -rf "${APP_DEST}"
    ditto "${src_app}" "${APP_DEST}"
  else
    sudo rm -rf "${APP_DEST}"
    sudo ditto "${src_app}" "${APP_DEST}"
  fi
  echo "Grammeron installed to ${APP_DEST}"
  echo "If macOS Gatekeeper warns on first launch of an unsigned build, right-click Grammeron.app in /Applications -> Open."
  open "${APP_DEST}" || true
}

if [ -n "${DMG_URL}" ]; then
  DMG_NAME="$(basename "${DMG_URL}")"
  DMG_PATH="${TMPDIR_WORK}/${DMG_NAME}"
  echo "Downloading ${DMG_NAME}..."
  curl -fsSL -H "User-Agent: Grammeron-Installer" "${DMG_URL}" -o "${DMG_PATH}"
  verify_sha256_if_available "${DMG_PATH}" "${DMG_NAME}"

  MOUNT_POINT="${TMPDIR_WORK}/mnt"
  mkdir -p "${MOUNT_POINT}"
  hdiutil attach "${DMG_PATH}" -mountpoint "${MOUNT_POINT}" -nobrowse -quiet
  SRC_APP="$(find "${MOUNT_POINT}" -maxdepth 2 -name "Grammeron.app" -print -quit)"
  if [ -z "${SRC_APP}" ]; then
    echo "ERROR: Grammeron.app not found inside ${DMG_NAME}." >&2
    exit 1
  fi
  install_app_bundle "${SRC_APP}"
  exit 0
fi

if [ -n "${MAC_ZIP_URL}" ]; then
  ZIP_NAME="$(basename "${MAC_ZIP_URL}")"
  ZIP_PATH="${TMPDIR_WORK}/${ZIP_NAME}"
  echo "Downloading ${ZIP_NAME}..."
  curl -fsSL -H "User-Agent: Grammeron-Installer" "${MAC_ZIP_URL}" -o "${ZIP_PATH}"
  verify_sha256_if_available "${ZIP_PATH}" "${ZIP_NAME}"
  mkdir -p "${TMPDIR_WORK}/unpacked"
  ditto -x -k "${ZIP_PATH}" "${TMPDIR_WORK}/unpacked"
  SRC_APP="$(find "${TMPDIR_WORK}/unpacked" -maxdepth 3 -name "Grammeron.app" -print -quit)"
  if [ -z "${SRC_APP}" ]; then
    echo "ERROR: Grammeron.app not found inside ${ZIP_NAME}." >&2
    exit 1
  fi
  install_app_bundle "${SRC_APP}"
  exit 0
fi

echo "Prebuilt macOS .dmg binaries are produced via GitHub Actions and have not been attached to the latest release yet."
if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "ERROR: Node.js 20+ and npm are required to build Grammeron.app from the release tarball when no prebuilt .dmg is attached." >&2
  echo "Install Node.js from https://nodejs.org or trigger the GitHub Actions release workflow to publish macOS .dmg installers." >&2
  exit 1
fi

NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [ "${NODE_MAJOR}" -lt 20 ]; then
  echo "ERROR: Node.js 20+ is required (found $(node -v))." >&2
  exit 1
fi

TAG_NAME="$(printf '%s\n' "${RELEASE_JSON}" | sed -n 's/.*"tag_name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1)"
TAR_URL="https://github.com/${REPO}/archive/refs/tags/${TAG_NAME}.tar.gz"
TAR_PATH="${TMPDIR_WORK}/src.tar.gz"
SRC_DIR="${TMPDIR_WORK}/src"

echo "Building Grammeron.app cleanly inside a temporary directory from release ${TAG_NAME}..."
curl -fsSL -H "User-Agent: Grammeron-Installer" "${TAR_URL}" -o "${TAR_PATH}"
mkdir -p "${SRC_DIR}"
tar -xzf "${TAR_PATH}" -C "${SRC_DIR}" --strip-components=1

pushd "${SRC_DIR}" >/dev/null
npm ci
npm run build
npx --yes electron-builder@26 --mac dir --publish never
SRC_APP="$(find "${SRC_DIR}/release" -maxdepth 3 -name "Grammeron.app" -print -quit)"
popd >/dev/null

if [ -z "${SRC_APP}" ]; then
  echo "ERROR: Failed to build Grammeron.app." >&2
  exit 1
fi

install_app_bundle "${SRC_APP}"
