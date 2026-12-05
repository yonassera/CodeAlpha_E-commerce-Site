const loginForm = document.querySelector(".login-form");
const msgText = document.querySelector(".msg");
const emailInput = document.getElementById("email");
const passwordInput = document.getElementById("password");
const demoUserBtn = document.querySelector(".demo-user-btn");
const demoAdminBtn = document.querySelector(".demo-admin-btn");

demoUserBtn.addEventListener("click", () => {
  emailInput.value = "user@gmail.com";
  passwordInput.value = "123456";
  msgText.textContent = "";
});

demoAdminBtn.addEventListener("click", () => {
  emailInput.value = "admin@gmail.com";
  passwordInput.value = "123456";
  msgText.textContent = "";
});

loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const formData = new FormData(e.target);

  const response = await fetch("/api/login", {
    method: "POST",
    body: formData,
  });

  const result = await response.json();

  if (result.success) {
    window.location.href = result.redirectUrl;
    loginForm.reset();
  } else {
    msgText.style.color = "red";
    msgText.textContent = result.message;
  }
});
