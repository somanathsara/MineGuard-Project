// Copy to secrets.h (git-ignored). Never put these values in the frontend.
#define WIFI_SSID     "your-wifi"
#define WIFI_PASSWORD "your-wifi-password"
#define API_URL       "https://YOUR-SERVICE.onrender.com/api/iot/data"
#define DEVICE_ID     "ESP32_RX_01"
#define DEVICE_TOKEN  "same token as in DEVICE_TOKENS"

// Root certificate of your backend's HTTPS chain (PEM). See README, section 6.
static const char ROOT_CA[] = R"PEM(
-----BEGIN CERTIFICATE-----
PASTE_ROOT_CERTIFICATE_HERE
-----END CERTIFICATE-----
)PEM";
