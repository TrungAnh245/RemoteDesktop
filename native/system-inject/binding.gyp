{
  "targets": [
    {
      "target_name": "system_inject",
      "sources": ["launcher.cc"],
      "include_dirs": [
        "<!@(node -p \"require('node-addon-api').include\")"
      ],
      "defines": ["NAPI_DISABLE_CPP_EXCEPTIONS"],
      "libraries": ["-ladvapi32", "-luser32", "-lwtsapi32", "-luserenv"],
      "conditions": [
        ["OS!='win'", { "sources": [] }]
      ]
    },
    {
      "target_name": "inject-agent",
      "type": "executable",
      "sources": ["agent.cc"],
      "libraries": ["-luser32", "-lgdiplus", "-lgdi32", "-lole32"],
      "conditions": [
        ["OS!='win'", { "sources": [] }]
      ]
    }
  ]
}
