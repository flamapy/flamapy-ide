/* eslint-disable react/prop-types */

import { useEffect, useRef } from "react";
import { Editor } from "@monaco-editor/react";
import * as Y from "yjs";
import { WebsocketProvider } from "y-websocket";
import { MonacoBinding } from "y-monaco";
import { followIndentation, INDENTATION } from "./indentation";
import { markerRange } from "./markerRange";

// Validation parses the model and rebuilds it in Pyodide — far too heavy to run
// on every keystroke, so editor changes are debounced.
const VALIDATE_DEBOUNCE_MS = 400;

const NO_MARKERS = [];

function UVLEditor({
  editorRef,
  validateModel,
  defaultCode = "",
  hide,
  collabConfig,
  onEditorMount,
  onContentChange,
  darkMode,
  markers = NO_MARKERS,
}) {
  const collabRefs = useRef({ provider: null, ydoc: null });
  const monacoRef = useRef(null);

  // Keep the latest validateModel without re-creating the debounced handler.
  const validateRef = useRef(validateModel);
  validateRef.current = validateModel;
  const debounceTimerRef = useRef(null);

  // Keep the latest onContentChange too (same reason as validateModel).
  const contentChangeRef = useRef(onContentChange);
  contentChangeRef.current = onContentChange;

  function handleChange(value) {
    // Immediate: the shell's document store mirrors every keystroke (undebounced) so
    // other views always read current text. Validation stays debounced below.
    contentChangeRef.current?.(value ?? editorRef.current?.getValue() ?? "");
    clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(
      () => validateRef.current(),
      VALIDATE_DEBOUNCE_MS
    );
  }

  useEffect(() => {
    return () => {
      clearTimeout(debounceTimerRef.current);
      collabRefs.current?.provider?.destroy();
      collabRefs.current?.ydoc?.destroy();
    };
  }, []);

  useEffect(() => {
    if (monacoRef.current) {
      monacoRef.current.editor.setTheme(darkMode ? "vs-dark" : "vs");
    }
  }, [darkMode]);

  // Underline the problems of the model, with the message on hover.
  const markersRef = useRef(markers);
  markersRef.current = markers;
  function showMarkers() {
    const monaco = monacoRef.current;
    const model = editorRef.current?.getModel();
    if (!monaco || !model) return;
    const severities = {
      error: monaco.MarkerSeverity.Error,
      warning: monaco.MarkerSeverity.Warning,
      info: monaco.MarkerSeverity.Info,
    };
    monaco.editor.setModelMarkers(model, "problems", markersRef.current.map((marker) => ({
      ...markerRange(marker, model),
      message: marker.message,
      severity: severities[marker.severity],
    })));
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(showMarkers, [markers]);

  function handleEditorDidMount(editor, monaco) {
    editorRef.current = editor;
    monacoRef.current = monaco;
    followIndentation(editor.getModel());
    showMarkers();
    monaco.editor.setTheme(darkMode ? "vs-dark" : "vs");
    onEditorMount?.();
    monaco.languages.register({ id: "uvl" });

    // Set the tokens provider (syntax highlighting)
    monaco.languages.setMonarchTokensProvider("uvl", {
      defaultToken: "",
      tokenPostfix: ".uvl",

      keywords: [
        "root",
        "features",
        "constraints",
        "group",
        "and",
        "or",
        "xor",
        "alternative",
        "optional",
        "mandatory",
      ],

      operators: ["=", "==", "!", ">", "<", ">=", "<=", "&&", "||", "!", "+"],

      symbols: /[=><!~?:&|+*/^%-]+/,

      escapes: /\\(?:[abfnrtv\\"'0-9x])/,

      tokenizer: {
        root: [
          // Identifiers and keywords
          [
            /[a-z_$][\w$]*/,
            {
              cases: {
                "@keywords": "keyword",
                "@default": "identifier",
              },
            },
          ],

          // Whitespace
          { include: "@whitespace" },

          // Delimiters and operators
          [/[{}()[\]]/, "@brackets"],
          [/[<>](?!@symbols)/, "@brackets"],
          [
            /@symbols/,
            {
              cases: {
                "@operators": "operator",
                "@default": "",
              },
            },
          ],

          // Numbers
          [/\d*\.\d+([eE][-+]?\d+)?/, "number.float"],
          [/\d+/, "number"],

          // Strings
          [/"([^"\\]|\\.)*$/, "string.invalid"], // Non-terminated string
          [/"$/, "string.escape", "@popall"],
          [/"/, "string", "@string"],

          // Comments
          [/\/\*/, "comment", "@comment"],
          [/\/\/.*$/, "comment"],
        ],

        comment: [
          [/[^/*]+/, "comment"],
          [/\*\//, "comment", "@pop"],
          [/[/*]/, "comment"],
        ],

        string: [
          [/[^\\"]+/, "string"],
          [/@escapes/, "string.escape"],
          [/\\./, "string.escape.invalid"],
          [/"/, "string", "@pop"],
        ],

        whitespace: [
          [/[ \t\r\n]+/, ""],
          [/\/\*/, "comment", "@comment"],
          [/\/\/.*$/, "comment"],
        ],
      },
    });

    // Define the language configuration (brackets, comments, etc.)
    monaco.languages.setLanguageConfiguration("uvl", {
      comments: {
        lineComment: "//",
        blockComment: ["/*", "*/"],
      },
      brackets: [
        ["{", "}"],
        ["[", "]"],
        ["(", ")"],
      ],
      autoClosingPairs: [
        { open: "{", close: "}" },
        { open: "[", close: "]" },
        { open: "(", close: ")" },
        { open: '"', close: '"' },
      ],
    });
    monaco.languages.registerCompletionItemProvider("uvl", {
      provideCompletionItems: (model, position) => {
        const word = model.getWordUntilPosition(position);
        const range = {
          startLineNumber: position.lineNumber,
          endLineNumber: position.lineNumber,
          startColumn: word.startColumn,
          endColumn: word.endColumn,
        };
        const kw = (label, insertText, detail) => ({
          label,
          kind: monaco.languages.CompletionItemKind.Keyword,
          insertText,
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          detail,
          range,
        });
        return {
          suggestions: [
            kw("namespace",  "namespace ${1:ModelName}\n",         "Declare model namespace"),
            kw("features",   "features\n\t${1:Root}\n",            "Feature declarations block"),
            kw("constraints","constraints\n\t${1:constraint}\n",   "Constraints block"),
            kw("mandatory",  "mandatory\n\t\t${1:Feature}\n",      "Mandatory group"),
            kw("optional",   "optional\n\t\t${1:Feature}\n",       "Optional group"),
            kw("alternative","alternative\n\t\t${1:Feature}\n",    "Alternative (XOR) group"),
            kw("or",         "or\n\t\t${1:Feature}\n",             "Or group"),
          ],
        };
      },
    });

    if (collabConfig?.enabled) {
      const ydoc = new Y.Doc();
      const provider = new WebsocketProvider(
        collabConfig.endpoint,
        collabConfig.docId,
        ydoc
      );
      const yText = ydoc.getText("uvl");

      if (yText.length === 0 && defaultCode) {
        yText.insert(0, defaultCode);
      }

      new MonacoBinding(
        yText,
        editor.getModel(),
        new Set([editor]),
        provider.awareness
      );

      provider.awareness.setLocalStateField("user", {
        name: collabConfig.userName || "anonymous",
      });

      collabRefs.current = { provider, ydoc };
    } else if (defaultCode) {
      editor.setValue(defaultCode);
    }
  }

  return (
    <div className={`flex-1 bg-gray-100 dark:bg-gray-900 text-black dark:text-gray-100 p-4 ${hide && "hidden"}`}>
      <div className="grid grid-cols-1 grid-rows-1 h-full w-full rounded-lg">
        <Editor
          key={collabConfig?.enabled ? `collab-${collabConfig.docId}` : "solo"}
          defaultLanguage="uvl"
          defaultValue={collabConfig?.enabled ? "" : defaultCode}
          theme={darkMode ? "vs-dark" : "vs"}
          onMount={handleEditorDidMount}
          onChange={handleChange}
          options={INDENTATION}
        />
      </div>
    </div>
  );
}

export default UVLEditor;
