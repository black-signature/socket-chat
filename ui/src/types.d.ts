type Message = {
  id: number;
  author: "You" | "Maya";
  text: string;
  time: string;
  mine?: boolean;
};
