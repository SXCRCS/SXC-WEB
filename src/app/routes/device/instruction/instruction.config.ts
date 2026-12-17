export class InstructionConfig {

  private _i18n: { [key: string]: string };
  private _instruction: { [key: string]: string[] } = {
    // stacker: ['home', 'prePickup', 'preSend', 'pickup', 'send', 'pickupAndSend', 'move'],
    conveyor: ['forward', 'reverse', 'send'],
    // elevator: ['pickup', 'send'],
    elevator: ['changeLayer','pickup', 'send'],
    railCar: ['move', 'pickup', 'send'],
    rgv: ['97', '98', '99', '100']
  };

  constructor() {
    this._i18n = {
      'LanewayVirtual': 'routes.device.types.laneway.instructions.virtual',
      'ConveyorReceive': 'routes.device.types.conveyor.instructions.receive',
      'RgvMove': 'routes.device.types.railCar.instructions.move',
      'RgvPickup': 'routes.device.types.railCar.instructions.pickup',
      'RgvSend': 'routes.device.types.railCar.instructions.send'
    };
    for (let key in this._instruction) {
      for (let item of this._instruction[key]) {
        this._i18n[`${key.replace(key[0], key[0].toUpperCase())}${item.replace(item[0], item[0].toUpperCase())}`] = `routes.device.types.${key}.instructions.${item}`;
      }
    }
  }

  public get i18n() {
    return this._i18n;
  }

  public get instruction() {
    return this._instruction;
  }
}