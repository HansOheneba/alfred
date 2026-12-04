"""Builds the "Send to Alfred" iPhone shortcut as an unsigned plist.

    python3 shortcuts/build-send-to-alfred.py [--host https://app.alfred.designtechie.com] [--out FILE]

The host defaults to staging. Sign the result on a Mac with:

    shortcuts sign --mode anyone --input FILE --output public/send-to-alfred.shortcut

A Message automation on the word "bal" runs it with the text as input. On the
phone it:
  1. sends an empty ping and stops when there is no input, so Settings can
     show that the automation fired;
  2. stops on a one-time code, verification code, PIN or password;
  3. stops unless a payment phrase has its own amount attached;
  4. cuts long numbers to their last four digits;
  5. posts {text, receivedAt} as JSON.
The patterns come from shortcuts/sms-filter.json (`npm run shortcut:filter`),
the same table the server checks with. The forwarding key and the staging
pass are asked for when the shortcut is imported, never built in.
"""

import argparse
import json
import plistlib
import uuid
from pathlib import Path

STAGING = "https://alfred-staging.designtechie.com"
OBJ = "￼"
FILTER = json.loads((Path(__file__).parent / "sms-filter.json").read_text())


def uid() -> str:
    return str(uuid.uuid4()).upper()


def text(value: str) -> dict:
    return {"Value": {"string": value, "attachmentsByRange": {}}, "WFSerializationType": "WFTextTokenString"}


def output(action_uuid: str, name: str) -> dict:
    return {"OutputName": name, "OutputUUID": action_uuid, "Type": "ActionOutput"}


def token(attachment: dict, before: str = "") -> dict:
    """A text field holding one variable, optionally after fixed text."""
    return {
        "Value": {"string": f"{before}{OBJ}", "attachmentsByRange": {f"{{{len(before)}, 1}}": attachment}},
        "WFSerializationType": "WFTextTokenString",
    }


def variable(attachment: dict) -> dict:
    return {"Type": "Variable", "Variable": {"Value": attachment, "WFSerializationType": "WFTextTokenAttachment"}}


def action(identifier: str, **params) -> dict:
    return {"WFWorkflowActionIdentifier": f"is.workflow.actions.{identifier}", "WFWorkflowActionParameters": params}


def if_value(group: str, value: dict, present: bool) -> dict:
    # 100: has any value. 101: does not have any value.
    return action("conditional", UUID=uid(), GroupingIdentifier=group, WFControlFlowMode=0, WFCondition=100 if present else 101, WFInput=variable(value))


def otherwise(group: str) -> dict:
    return action("conditional", UUID=uid(), GroupingIdentifier=group, WFControlFlowMode=1)


def end_if(group: str) -> dict:
    return action("conditional", UUID=uid(), GroupingIdentifier=group, WFControlFlowMode=2)


def match(match_id: str, pattern: str, source: dict) -> dict:
    return action("text.match", UUID=match_id, WFMatchTextPattern=pattern, WFMatchTextCaseSensitive=False, text=token(source))


def build(host: str) -> dict:
    key_id, pass_id, input_id = uid(), uid(), uid()
    credential_id, payment_id, masked_id, date_id = uid(), uid(), uid(), uid()
    has_input, is_credential, no_payment = uid(), uid(), uid()
    message = output(input_id, "Text")

    def post(body: dict | None) -> dict:
        headers = [
            {"WFItemType": 0, "WFKey": text("Authorization"), "WFValue": token(output(key_id, "Text"), "Bearer ")},
            {"WFItemType": 0, "WFKey": text("x-vercel-protection-bypass"), "WFValue": token(output(pass_id, "Text"))},
        ]
        params = {
            "UUID": uid(),
            "WFURL": f"{host.rstrip('/')}/api/ingest/sms",
            "WFHTTPMethod": "POST",
            "ShowHeaders": True,
            "WFHTTPHeaders": {"Value": {"WFDictionaryFieldValueItems": headers}, "WFSerializationType": "WFDictionaryFieldValue"},
        }
        if body is not None:
            params["WFHTTPBodyType"] = "JSON"
            params["WFJSONValues"] = {"Value": {"WFDictionaryFieldValueItems": [
                {"WFItemType": 0, "WFKey": text(name), "WFValue": token(value)} for name, value in body.items()
            ]}, "WFSerializationType": "WFDictionaryFieldValue"}
        return action("downloadurl", **params)

    actions = [
        # 0 and 1: filled in by the import questions.
        action("gettext", UUID=key_id, WFTextActionText=text("")),
        action("gettext", UUID=pass_id, WFTextActionText=text("")),
        # 2: the message iOS passed in, as text.
        action("gettext", UUID=input_id, WFTextActionText=token({"Type": "ExtensionInput"})),
        if_value(has_input, message, True),
        match(credential_id, FILTER["credential"], message),
        if_value(is_credential, output(credential_id, "Matches"), True),
        action("exit"),
        end_if(is_credential),
        match(payment_id, FILTER["payment"], message),
        if_value(no_payment, output(payment_id, "Matches"), False),
        action("exit"),
        end_if(no_payment),
        action(
            "text.replace",
            UUID=masked_id,
            WFInput=token(message),
            WFReplaceTextRegularExpression=True,
            WFReplaceTextCaseSensitive=False,
            WFReplaceTextFind=FILTER["mask"]["pattern"],
            WFReplaceTextReplace=FILTER["mask"]["replacement"],
        ),
        action("format.date", UUID=date_id, WFDateFormatStyle="ISO 8601", WFISO8601IncludeTime=True, WFDate=token({"Type": "CurrentDate"})),
        post({"text": output(masked_id, "Updated Text"), "receivedAt": output(date_id, "Formatted Date")}),
        otherwise(has_input),
        post(None),
        end_if(has_input),
    ]

    return {
        "WFWorkflowActions": actions,
        "WFWorkflowClientVersion": "2700.0.4",
        "WFWorkflowMinimumClientVersion": 900,
        "WFWorkflowMinimumClientVersionString": "900",
        "WFWorkflowHasOutputFallback": False,
        "WFWorkflowHasShortcutInputVariables": True,
        # Run as an action with no input: carry on (the empty ping), never "Ask for text".
        "WFWorkflowNoInputBehavior": {"Name": "WFWorkflowNoInputBehaviorDoNothing", "Parameters": {}},
        "WFWorkflowIcon": {"WFWorkflowIconGlyphNumber": 59412, "WFWorkflowIconStartColor": 4292093695},
        "WFWorkflowImportQuestions": [
            {
                "ActionIndex": 0,
                "Category": "Parameter",
                "ParameterKey": "WFTextActionText",
                "Text": "Paste your Alfred forwarding key from Settings (it starts with alf_).",
                "DefaultValue": "",
            },
            {
                "ActionIndex": 1,
                "Category": "Parameter",
                "ParameterKey": "WFTextActionText",
                "Text": "Staging pass. Leave this blank unless Alfred gave you one.",
                "DefaultValue": "",
            },
        ],
        "WFWorkflowInputContentItemClasses": ["WFStringContentItem", "WFRichTextContentItem", "WFGenericFileContentItem"],
        "WFWorkflowOutputContentItemClasses": [],
        "WFWorkflowTypes": ["ActionExtension"],
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--host", default=STAGING, help="Alfred's address; the endpoint is <host>/api/ingest/sms")
    parser.add_argument("--out", default="send-to-alfred.unsigned.shortcut")
    args = parser.parse_args()
    with open(args.out, "wb") as handle:
        plistlib.dump(build(args.host), handle, fmt=plistlib.FMT_XML)
