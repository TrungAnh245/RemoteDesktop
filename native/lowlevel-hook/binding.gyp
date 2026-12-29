{
  "targets": [
    {
      "target_name": "lowlevel_hook",
      "sources": ["hook.cc"],
      "include_dirs": [
        "<!@(node -p \"require('node-addon-api').include\")"
      ],
      "defines": ["NAPI_DISABLE_CPP_EXCEPTIONS"],
      "libraries": ["-luser32"],
      "conditions": [
        ["OS!='win'", { "sources": [] }]
      ]
    }
  ]
}
