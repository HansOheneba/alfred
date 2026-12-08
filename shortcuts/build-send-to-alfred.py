"""Builds the "Send to Alfred" iPhone shortcut as an unsigned plist.

    python3 shortcuts/build-send-to-alfred.py [--host https://app.alfred.designtechie.com] [--out FILE] [--link-file PATH]

The host defaults to staging. Sign the result on a Mac with:

    shortcuts sign --mode anyone --input FILE --output "public/Send to Alfred.shortcut"

The file name is the name the shortcut imports as. It asks nothing on import.

Alfred's "Link to my account" button runs it with `alfred-link:{"key":"alf_…","pass":"…","account":"…"}`
as input (lib/bank/shortcut-link.ts). Then it:
  1. asks "Switch Alfred account?" when link.json already holds a different account (or, for a link.json
     saved before links carried one, a different key), and stops on Cancel, so a web page can't quietly
     send this iPhone's payment texts to someone else's account;
  2. saves that dictionary to Shortcuts/alfred-link.json;
  3. sends the empty ping with the x-alfred-link header, so Alfred sees the key arrive;
  4. stops. Alfred runs it through x-callback-url, so Shortcuts itself goes back to the page that asked.

A Message automation runs it with the text as input. Then it reads the key and pass from
link.json (and stops if there is none) and:
  1. sends an empty ping and stops when there is no input, so Settings can
     show that the automation fired;
  2. stops on a one-time code, verification code, PIN or password;
  3. stops unless a payment phrase has its own amount attached;
  4. cuts long numbers to their last four digits;
  5. posts {text, receivedAt} as JSON.
The patterns come from shortcuts/sms-filter.json (`npm run shortcut:filter`),
the same table the server checks with.
"""

import argparse
import json
import plistlib
import uuid
from pathlib import Path

STAGING = "https://alfred-staging.designtechie.com"
OBJ = "￼"
FILTER = json.loads((Path(__file__).parent / "sms-filter.json").read_text())
LINK_MARKER = "alfred-link:"
# At the top of the Shortcuts folder, not in a folder of its own: on an iPhone that never had an Alfred
# folder, Get File stops with "The selected location doesn't exist" even with Error If Not Found off.
LINK_FILE = "alfred-link.json"
LINKED = ("Linked to Alfred", "Go back to Alfred to finish.")
NOT_LINKED = ("Couldn’t link", "Go back to Alfred and try again.")
KEY_PATTERN = "^alf_[A-Za-z0-9_-]{20,64}$"
# Run on "saved account|new account|saved key|new key". It matches, and the shortcut asks, when both accounts
# are there and differ, or when one is missing and a saved key differs from the new one. Only fixed patterns:
# iOS 27 dropped the compare value of an "If … is not <variable>" built here, so no If compares two variables.
SWITCH_PATTERN = (
    r"^(?:([0-9a-f]{16})\|(?!\1\|)[0-9a-f]{16}\|"
    r"|(?![0-9a-f]{16}\|[0-9a-f]{16}\|)[^|]*\|[^|]*\|(alf_[A-Za-z0-9_-]+)\|(?!\2$))"
)


def uid() -> str:
    return str(uuid.uuid4()).upper()


def text(value: str) -> dict:
    return {"Value": {"string": value, "attachmentsByRange": {}}, "WFSerializationType": "WFTextTokenString"}


def output(action_uuid: str, name: str) -> dict:
    return {"OutputName": name, "OutputUUID": action_uuid, "Type": "ActionOutput"}


def tokens(*parts: str | dict) -> dict:
    """A text field of fixed text and variables, in order."""
    string, ranges = "", {}
    for part in parts:
        if isinstance(part, str):
            string += part
        else:
            ranges[f"{{{len(string)}, 1}}"] = part
            string += OBJ
    return {"Value": {"string": string, "attachmentsByRange": ranges}, "WFSerializationType": "WFTextTokenString"}


def token(attachment: dict, before: str = "") -> dict:
    """A text field holding one variable, optionally after fixed text."""
    return tokens(before, attachment)


def variable(attachment: dict) -> dict:
    return {"Type": "Variable", "Variable": {"Value": attachment, "WFSerializationType": "WFTextTokenAttachment"}}


def attachment(value: dict) -> dict:
    return {"Value": value, "WFSerializationType": "WFTextTokenAttachment"}


def action(identifier: str, **params) -> dict:
    return {"WFWorkflowActionIdentifier": f"is.workflow.actions.{identifier}", "WFWorkflowActionParameters": params}


def if_value(group: str, value: dict, present: bool) -> dict:
    # 100: has any value. 101: does not have any value.
    return action("conditional", UUID=uid(), GroupingIdentifier=group, WFControlFlowMode=0, WFCondition=100 if present else 101, WFInput=variable(value))


def otherwise(group: str) -> dict:
    return action("conditional", UUID=uid(), GroupingIdentifier=group, WFControlFlowMode=1)


def end_if(group: str) -> dict:
    return action("conditional", UUID=uid(), GroupingIdentifier=group, WFControlFlowMode=2)


def stop_unless(value: dict) -> list[dict]:
    group = uid()
    return [if_value(group, value, False), action("exit"), end_if(group)]


def match(match_id: str, pattern: str, source: dict, case_sensitive: bool = False) -> dict:
    return action("text.match", UUID=match_id, WFMatchTextPattern=pattern, WFMatchTextCaseSensitive=case_sensitive, text=token(source))


def dictionary(dict_id: str, source: dict) -> dict:
    return action("detect.dictionary", UUID=dict_id, WFInput=attachment(source))


def value_for(value_id: str, dict_id: str, key: str) -> dict:
    return action("getvalueforkey", UUID=value_id, WFGetDictionaryValueType="Value", WFDictionaryKey=key, WFInput=attachment(output(dict_id, "Dictionary")))


def post(host: str, key: dict, pass_: dict, body: dict | None = None, link: bool = False, post_id: str | None = None) -> dict:
    headers = [
        {"WFItemType": 0, "WFKey": text("Authorization"), "WFValue": token(key, "Bearer ")},
        {"WFItemType": 0, "WFKey": text("x-vercel-protection-bypass"), "WFValue": token(pass_)},
    ]
    if link:
        headers.append({"WFItemType": 0, "WFKey": text("x-alfred-link"), "WFValue": text("1")})
    params = {
        "UUID": post_id or uid(),
        "WFURL": f"{host}/api/ingest/sms",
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


def confirm_switch(key: dict, account: dict, link_file: str) -> list[dict]:
    """Ask before a link for someone else replaces the saved one. Cancel stops the shortcut."""
    file_id, dict_id, saved_key_id, saved_account_id, both_id, switch_id, asks = uid(), uid(), uid(), uid(), uid(), uid(), uid()
    saved_key, saved_account = output(saved_key_id, "Dictionary Value"), output(saved_account_id, "Dictionary Value")
    return [
        action("documentpicker.open", UUID=file_id, WFGetFilePath=text(link_file), WFFileErrorIfNotFound=False, WFShowFilePicker=False),
        dictionary(dict_id, output(file_id, "File")),
        value_for(saved_account_id, dict_id, "account"),
        value_for(saved_key_id, dict_id, "key"),
        action("gettext", UUID=both_id, WFTextActionText=tokens(saved_account, "|", account, "|", saved_key, "|", key)),
        match(switch_id, SWITCH_PATTERN, output(both_id, "Text"), case_sensitive=True),
        if_value(asks, output(switch_id, "Matches"), True),
        action(
            "alert",
            UUID=uid(),
            WFAlertActionTitle="Switch Alfred account?",
            WFAlertActionMessage="Payment texts from this iPhone will go to a different Alfred account.",
            WFAlertActionCancelButtonShown=True,
            WFAlertActionOKButtonTitle="Switch",
            WFAlertActionCancelButtonTitle="Cancel",
        ),
        end_if(asks),
    ]


def say_if_linked(post_id: str) -> list[dict]:
    """Alfred answers the link with {"outcome": "linked"}. Read the reply as text, so it works however Shortcuts parses it."""
    linked_id, linked = uid(), uid()
    def alert(title: str, message: str) -> dict:
        return action("alert", UUID=uid(), WFAlertActionTitle=title, WFAlertActionMessage=message, WFAlertActionCancelButtonShown=False)
    return [
        match(linked_id, r"\blinked\b", output(post_id, "Contents of URL"), case_sensitive=True),
        if_value(linked, output(linked_id, "Matches"), True),
        alert(*LINKED),
        otherwise(linked),
        alert(*NOT_LINKED),
        end_if(linked),
    ]


def pending_file(link_file: str) -> str:
    """alfred-link.json → alfred-link-pending.json: where a new link is saved first."""
    return link_file[: -len(".json")] + "-pending.json" if link_file.endswith(".json") else link_file + "-pending"


def link_actions(host: str, message: dict, link_file: str) -> list[dict]:
    """Input from "Link to my account": confirm a switch, save the key, pass and account, tell Alfred, say whether it worked."""
    is_link, json_id, dict_id, key_id, pass_id, account_id, key_ok = uid(), uid(), uid(), uid(), uid(), uid(), uid()
    linking, post_id = uid(), uid()
    key, pass_, account = output(key_id, "Dictionary Value"), output(pass_id, "Dictionary Value"), output(account_id, "Dictionary Value")
    return [
        match(is_link, f"^{LINK_MARKER}", message, case_sensitive=True),
        if_value(linking, output(is_link, "Matches"), True),
        action(
            "text.replace",
            UUID=json_id,
            WFInput=token(message),
            WFReplaceTextRegularExpression=True,
            WFReplaceTextCaseSensitive=True,
            WFReplaceTextFind=f"^{LINK_MARKER}",
            WFReplaceTextReplace="",
        ),
        dictionary(dict_id, output(json_id, "Updated Text")),
        value_for(key_id, dict_id, "key"),
        value_for(pass_id, dict_id, "pass"),
        value_for(account_id, dict_id, "account"),
        match(key_ok, KEY_PATTERN, key),
        *stop_unless(output(key_ok, "Matches")),
        # Save before the first read: Save File makes the Shortcuts folder on an iPhone that has never had one,
        # while Get File stops there with "The selected location doesn't exist", even with Error If Not Found off.
        # It goes beside the link, so a Cancel at "Switch Alfred account?" leaves the saved link as it was.
        action("documentpicker.save", UUID=uid(), WFInput=attachment(output(dict_id, "Dictionary")), WFAskWhereToSave=False, WFFileDestinationPath=text(pending_file(link_file)), WFSaveFileOverwrite=True),
        *confirm_switch(key, account, link_file),
        action("documentpicker.save", UUID=uid(), WFInput=attachment(output(dict_id, "Dictionary")), WFAskWhereToSave=False, WFFileDestinationPath=text(link_file), WFSaveFileOverwrite=True),
        post(host, key, pass_, link=True, post_id=post_id),
        *say_if_linked(post_id),
        # No Open URL: from Safari, x-callback-url goes back after the alert; the Home Screen app can't be opened by URL.
        action("exit"),
        end_if(linking),
    ]


def build(host: str, link_file: str = LINK_FILE) -> dict:
    host = host.rstrip("/")
    input_id, file_id, dict_id, key_id, pass_id = uid(), uid(), uid(), uid(), uid()
    credential_id, payment_id, masked_id, date_id = uid(), uid(), uid(), uid()
    has_text, has_input, is_credential, no_payment = uid(), uid(), uid(), uid()
    message = output(input_id, "Text")
    key, pass_ = output(key_id, "Dictionary Value"), output(pass_id, "Dictionary Value")

    actions = [
        # The message iOS passed in, or the link from Alfred, as text.
        action("gettext", UUID=input_id, WFTextActionText=token({"Type": "ExtensionInput"})),
        *link_actions(host, message, link_file),
        # The key and pass saved by the link. Not linked yet: stop quietly.
        action("documentpicker.open", UUID=file_id, WFGetFilePath=text(link_file), WFFileErrorIfNotFound=False, WFShowFilePicker=False),
        dictionary(dict_id, output(file_id, "File")),
        value_for(key_id, dict_id, "key"),
        value_for(pass_id, dict_id, "pass"),
        *stop_unless(key),
        # An empty Text still "has any value", so look for a character instead.
        match(has_text, r"\S", message),
        if_value(has_input, output(has_text, "Matches"), True),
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
        post(host, key, pass_, {"text": output(masked_id, "Updated Text"), "receivedAt": output(date_id, "Formatted Date")}),
        otherwise(has_input),
        post(host, key, pass_),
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
        # The key arrives through "Link to my account", so nothing is asked on import.
        "WFWorkflowImportQuestions": [],
        "WFWorkflowInputContentItemClasses": ["WFStringContentItem", "WFRichTextContentItem", "WFGenericFileContentItem"],
        "WFWorkflowOutputContentItemClasses": [],
        "WFWorkflowTypes": ["ActionExtension"],
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--host", default=STAGING, help="Alfred's address; the endpoint is <host>/api/ingest/sms")
    parser.add_argument("--out", default="Send to Alfred.unsigned.shortcut")
    parser.add_argument("--link-file", default=LINK_FILE, help="where in the Shortcuts folder the link is kept; only the check changes it")
    args = parser.parse_args()
    with open(args.out, "wb") as handle:
        plistlib.dump(build(args.host, args.link_file), handle, fmt=plistlib.FMT_XML)
