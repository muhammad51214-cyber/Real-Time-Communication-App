from typing import Any, Dict
from channels.generic.websocket import AsyncJsonWebsocketConsumer

class RoomConsumer(AsyncJsonWebsocketConsumer):
    async def connect(self):
        user = self.scope.get("user")
        if not user or not user.is_authenticated:
            await self.close()
            return

        self.room = self.scope["url_route"]["kwargs"]["room"]
        self.group_name = f"room_{self.room}"
        self.username = user.username

        await self.channel_layer.group_add(self.group_name, self.channel_name)
        await self.accept()

        # Notify presence join
        await self.channel_layer.group_send(
            self.group_name,
            {
                "type": "room.event",
                "event": "presence",
                "payload": {"action": "join", "user": self.username},
            },
        )

    async def disconnect(self, code):
        # Notify presence leave
        if hasattr(self, "group_name"):
            await self.channel_layer.group_send(
                self.group_name,
                {
                    "type": "room.event",
                    "event": "presence",
                    "payload": {"action": "leave", "user": self.username},
                },
            )
            await self.channel_layer.group_discard(self.group_name, self.channel_name)

    async def receive_json(self, content: Dict[str, Any], **kwargs):
        """
        Expected messages:
        - {type: "signal", to?: "<username>", data: {type: "offer|answer|candidate", ...}}
        - {type: "whiteboard", line: {x1,y1,x2,y2,color,width}}
        """
        msg_type = content.get("type")
        if msg_type == "signal":
            # Attach sender
            payload = {
                "from": self.username,
                "to": content.get("to", None),
                "data": content.get("data", {}),
            }
            await self.channel_layer.group_send(
                self.group_name,
                {"type": "room.event", "event": "signal", "payload": payload},
            )
        elif msg_type == "whiteboard":
            # Pass through arbitrary whiteboard actions (draw line/rect/text, clear, etc.)
            payload = {"from": self.username}
            for k, v in content.items():
                if k != "type":
                    payload[k] = v
            await self.channel_layer.group_send(
                self.group_name,
                {"type": "room.event", "event": "whiteboard", "payload": payload},
            )
        else:
            # Unknown - ignore
            pass

    async def room_event(self, event):
        await self.send_json(
            {
                "event": event["event"],
                "payload": event["payload"],
            }
        )