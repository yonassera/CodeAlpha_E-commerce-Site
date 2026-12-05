const profileBtn = document.querySelector(".profile-btn");
const profilePopup = document.querySelector(".profile-popup");
const logoutBtn = document.querySelector(".logout-btn");
const profileName = document.querySelector(".profile-txt");
const adminBoardBtn = document.querySelector(".admin-board-btn");

async function safeJson(response) {
  const contentType = response.headers.get("content-type") || "";
  if (!response.ok || !contentType.includes("application/json")) {
    return { success: false };
  }
  try {
    return await response.json();
  } catch {
    return { success: false };
  }
}

async function fetchName() {
  if (!profileBtn) return;

  try {
    const response = await fetch("/get-user-info", {
      method: "GET",
    });

    const result = await safeJson(response);

    if (result.success) {
      if (profileName) {
        profileName.textContent = result.uname;
      }
      uname = result.uname;

      if (adminBoardBtn && result.role === "admin") {
        adminBoardBtn.style.display = "inline-flex";
      }

      profileBtn.addEventListener("click", (e) => {
        if (profilePopup) {
          profilePopup.classList.toggle("active");
        }

        window.addEventListener("click", (e) => {
          if (
            profilePopup &&
            !e.target.matches(".logout-btn, .profile-btn, .avatar, .profile-txt")
          ) {
            profilePopup.classList.remove("active");
          }
        });
      });

      if (logoutBtn) {
        logoutBtn.addEventListener("click", async (e) => {
          const response = await fetch("/logout", {
            method: "GET",
          });

          const result = await safeJson(response);
          if (result.success) {
            window.location.href = "/";
          }
        });
      }
    } else {
      profileBtn.addEventListener("click", (e) => {
        window.location.href = "/login";
      });
    }
  } catch {
    profileBtn.addEventListener("click", (e) => {
      window.location.href = "/login";
    });
  }
}

fetchName();