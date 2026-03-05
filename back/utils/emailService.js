const nodemailer = require("nodemailer");

const createTransporter = () => {
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT || "587"),
    secure: process.env.SMTP_SECURE === "true",
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASSWORD,
    },
  });
};

const generateVerificationCode = () => {
  return Math.floor(100000 + Math.random() * 900000).toString();
};

const sendPasswordResetEmail = async (email, code) => {
  const transporter = createTransporter();

  const mailOptions = {
    from: `"MedicHelp" <${process.env.SMTP_USER}>`,
    to: email,
    subject: "Сброс пароля",
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #333;">Сброс пароля</h2>
        <p>Здравствуйте!</p>
        <p>Вы запросили сброс пароля. Ваш код подтверждения:</p>
        <div style="background-color: #f5f5f5; padding: 20px; text-align: center; font-size: 32px; font-weight: bold; letter-spacing: 5px; margin: 20px 0;">
          ${code}
        </div>
        <p>Код действителен в течение 5 минут.</p>
        <p style="color: #666; font-size: 14px;">Если вы не запрашивали сброс пароля, проигнорируйте это письмо.</p>
      </div>
    `,
  };

  await transporter.sendMail(mailOptions);
};

const sendDoctorRegistrationPendingEmail = async (email, doctorName) => {
  const transporter = createTransporter();

  const mailOptions = {
    from: `"MedicHelp" <${process.env.SMTP_USER}>`,
    to: email,
    subject: "Заявка на регистрацию получена",
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #333;">Заявка принята</h2>
        <p>Здравствуйте, ${doctorName || "доктор"}!</p>
        <p>Ваша регистрация в MedicHelp отправлена на проверку администратору.</p>
        <p>После подтверждения вы получите отдельное письмо и сможете войти в систему.</p>
      </div>
    `,
  };

  await transporter.sendMail(mailOptions);
};

const sendDoctorApprovedEmail = async (email, doctorName) => {
  const transporter = createTransporter();

  const mailOptions = {
    from: `"MedicHelp" <${process.env.SMTP_USER}>`,
    to: email,
    subject: "Аккаунт подтвержден",
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #333;">Аккаунт подтвержден</h2>
        <p>Здравствуйте, ${doctorName || "доктор"}!</p>
        <p>Администратор подтвердил ваш аккаунт в MedicHelp.</p>
        <p>Теперь вы можете войти в приложение, используя ваш email и пароль.</p>
      </div>
    `,
  };

  await transporter.sendMail(mailOptions);
};

const sendDoctorCredentialsEmail = async (email, doctorName, temporaryPassword) => {
  const transporter = createTransporter();

  const mailOptions = {
    from: `"MedicHelp" <${process.env.SMTP_USER}>`,
    to: email,
    subject: "Ваш аккаунт врача в MedicHelp создан",
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #333;">Аккаунт врача создан</h2>
        <p>Здравствуйте, ${doctorName || "доктор"}!</p>
        <p>Администратор создал для вас аккаунт в MedicHelp.</p>
        <p><b>Email:</b> ${email}</p>
        <p><b>Временный пароль:</b> ${temporaryPassword}</p>
        <p>После входа рекомендуем сменить пароль через функцию восстановления пароля.</p>
      </div>
    `,
  };

  await transporter.sendMail(mailOptions);
};

module.exports = {
  generateVerificationCode,
  sendPasswordResetEmail,
  sendDoctorRegistrationPendingEmail,
  sendDoctorApprovedEmail,
  sendDoctorCredentialsEmail,
};
